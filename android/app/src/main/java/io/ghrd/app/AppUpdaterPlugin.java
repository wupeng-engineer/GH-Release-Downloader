package io.ghrd.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    private boolean isAllowedUpdateUrl(String raw) {
        try {
            URL url = new URL(raw);
            if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
            if (url.getUserInfo() != null) return false;
            String host = url.getHost().toLowerCase(Locale.ROOT);
            return host.equals("github.com")
                && url.getPath().toLowerCase(Locale.ROOT)
                    .startsWith("/wupeng-engineer/gh-release-downloader/releases/download/");
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isPrivateHost(String rawHost) {
        String host = rawHost == null ? "" : rawHost.toLowerCase(Locale.ROOT);
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
        while (host.endsWith(".")) host = host.substring(0, host.length() - 1);
        if (host.isEmpty()
            || host.equals("localhost")
            || host.endsWith(".localhost")
            || host.endsWith(".local")
            || host.endsWith(".internal")) return true;
        if (host.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")) {
            String[] parts = host.split("\\.");
            int a = Integer.parseInt(parts[0]);
            int b = Integer.parseInt(parts[1]);
            return a == 0 || a == 10 || a == 127 || (a == 169 && b == 254)
                || (a == 172 && b >= 16 && b <= 31)
                || (a == 192 && b == 168)
                || (a == 100 && b >= 64 && b <= 127)
                || a >= 224;
        }
        if (host.contains(":")) {
            return host.equals("::") || host.equals("::1") || host.startsWith("fc")
                || host.startsWith("fd") || host.startsWith("fe8") || host.startsWith("fe9")
                || host.startsWith("fea") || host.startsWith("feb") || host.startsWith("ff");
        }
        return false;
    }

    private boolean isAllowedRemoteHttps(String raw) {
        try {
            URL url = new URL(raw);
            if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
            if (url.getUserInfo() != null) return false;
            String host = url.getHost();
            return host != null && !host.isEmpty() && !isPrivateHost(host);
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isAllowedMirrorUpdateUrl(String raw, String baseUrl) {
        return raw.endsWith(baseUrl) && isAllowedRemoteHttps(raw);
    }

    private String normalizeDigest(String raw) {
        if (raw == null) return null;
        String value = raw.trim().toLowerCase(Locale.ROOT);
        if (value.isEmpty()) return null;
        if (value.startsWith("sha256:")) value = value.substring(7);
        if (!value.matches("^[0-9a-f]{64}$")) throw new IllegalArgumentException("更新包校验摘要无效");
        return value;
    }

    private String sha256Hex(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) digest.update(buffer, 0, read);
        }
        byte[] bytes = digest.digest();
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) builder.append(String.format(Locale.ROOT, "%02x", value));
        return builder.toString();
    }

    private String safeApkName(String raw) {
        String name = raw == null ? "" : new File(raw).getName();
        if (!name.matches("^GHRD-[A-Za-z0-9._+-]+\\.apk$")) {
            throw new IllegalArgumentException("更新文件名无效");
        }
        return name;
    }

    private boolean isInside(File parent, File child) {
        try {
            String base = parent.getCanonicalPath() + File.separator;
            String target = child.getCanonicalPath();
            return target.startsWith(base);
        } catch (IOException ignored) {
            return false;
        }
    }

    private void emit(JSObject event) {
        mainHandler.post(() -> notifyListeners("progress", event));
    }

    private void emitProgress(long downloaded, long total) {
        JSObject event = new JSObject();
        event.put("type", "progress");
        event.put("downloadedBytes", downloaded);
        if (total > 0) {
            event.put("totalBytes", total);
            event.put("percent", Math.min(100.0, (downloaded * 100.0) / total));
        }
        emit(event);
    }

    private void emitError(String message) {
        JSObject event = new JSObject();
        event.put("type", "error");
        event.put("message", message);
        emit(event);
    }

    @PluginMethod
    public void download(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String rawName = call.getString("fileName", "");
        final String url = rawUrl == null ? "" : rawUrl.trim();
        if (!isAllowedUpdateUrl(url)) {
            call.reject("不支持的更新下载地址");
            return;
        }
        final String fileName;
        try {
            fileName = safeApkName(rawName);
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        final String expectedDigest;
        final List<String> candidates = new ArrayList<>();
        try {
            expectedDigest = normalizeDigest(call.getString("expectedDigest"));
            if (expectedDigest == null) {
                call.reject("更新包缺少 SHA-256 摘要，无法校验");
                return;
            }
            JSArray rawUrls = call.getArray("urls");
            if (rawUrls != null) {
                for (int index = 0; index < rawUrls.length(); index += 1) {
                    String candidate = rawUrls.optString(index, "").trim();
                    if (candidate.isEmpty()) continue;
                    if (candidate.equals(url)) {
                        if (!candidates.contains(url)) candidates.add(url);
                        continue;
                    }
                    if (!isAllowedMirrorUpdateUrl(candidate, url)) continue;
                    if (!candidates.contains(candidate)) candidates.add(candidate);
                }
            }
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        if (!candidates.contains(url)) candidates.add(url);

        executor.execute(() -> {
            File dir = new File(getContext().getFilesDir(), "updates");
            if (!dir.exists() && !dir.mkdirs()) {
                emitError("无法创建更新目录");
                mainHandler.post(() -> call.reject("无法创建更新目录"));
                return;
            }
            File target = new File(dir, fileName);
            File part = new File(dir, fileName + ".part");
            String lastError = "更新下载失败";
            for (String candidateUrl : candidates) {
                HttpURLConnection connection = null;
                try {
                    if (part.exists() && !part.delete()) throw new IOException("无法清理旧的更新文件");
                    URL current = new URL(candidateUrl);
                    HttpURLConnection response = null;
                    for (int redirect = 0; redirect <= 5; redirect += 1) {
                        String currentUrl = current.toString();
                        boolean hopAllowed = expectedDigest != null
                            ? isAllowedRemoteHttps(currentUrl)
                            : isAllowedUpdateUrl(currentUrl);
                        if (!hopAllowed) throw new IOException("更新地址不受信任");
                        HttpURLConnection probe = (HttpURLConnection) current.openConnection();
                        probe.setInstanceFollowRedirects(false);
                        probe.setConnectTimeout(15000);
                        probe.setReadTimeout(30000);
                        probe.setRequestProperty("User-Agent", "GHRD-Android/" + BuildConfig.VERSION_NAME);
                        probe.setRequestProperty("Accept", "application/octet-stream");
                        int code = probe.getResponseCode();
                        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                            String location = probe.getHeaderField("Location");
                            probe.disconnect();
                            if (location == null || location.isEmpty()) throw new IOException("更新重定向缺少目标地址");
                            current = new URL(current, location);
                            continue;
                        }
                        if (code != 200) {
                            probe.disconnect();
                            throw new IOException("更新下载失败（HTTP " + code + "）");
                        }
                        response = probe;
                        break;
                    }
                    if (response == null) throw new IOException("更新重定向次数过多");
                    connection = response;
                    long total = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                        ? connection.getContentLengthLong()
                        : connection.getContentLength();
                    long downloaded = 0;
                    long lastEmit = 0;
                    try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            out.write(buffer, 0, read);
                            downloaded += read;
                            long now = System.currentTimeMillis();
                            if (now - lastEmit >= 200) {
                                lastEmit = now;
                                emitProgress(downloaded, total);
                            }
                        }
                        out.flush();
                    }
                    if (expectedDigest != null) {
                        String actual = sha256Hex(part);
                        if (!expectedDigest.equalsIgnoreCase(actual)) {
                            throw new IOException("更新包 SHA-256 校验失败");
                        }
                    }
                    if (target.exists() && !target.delete()) throw new IOException("无法替换旧的更新包");
                    if (!part.renameTo(target)) throw new IOException("无法保存更新包");
                    emitProgress(target.length(), target.length());
                    final String path = target.getAbsolutePath();
                    JSObject done = new JSObject();
                    done.put("type", "downloaded");
                    done.put("percent", 100);
                    done.put("downloadedBytes", target.length());
                    done.put("totalBytes", target.length());
                    done.put("path", path);
                    emit(done);
                    mainHandler.post(() -> {
                        JSObject result = new JSObject();
                        result.put("path", path);
                        call.resolve(result);
                    });
                    return;
                } catch (Exception error) {
                    lastError = error.getMessage() == null ? "更新下载失败" : error.getMessage();
                    //noinspection ResultOfMethodCallIgnored
                    part.delete();
                } finally {
                    if (connection != null) connection.disconnect();
                }
            }
            final String message = lastError;
            emitError(message);
            mainHandler.post(() -> call.reject(message));
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        String rawPath = call.getString("path", "");
        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("更新包路径为空");
            return;
        }
        File dir = new File(getContext().getFilesDir(), "updates");
        File apk = new File(rawPath);
        if (!apk.isFile() || !apk.getName().endsWith(".apk") || !isInside(dir, apk)) {
            call.reject("更新包不存在或路径无效");
            return;
        }
        try {
            PackageManager manager = getContext().getPackageManager();
            PackageInfo archive = manager.getPackageArchiveInfo(apk.getAbsolutePath(), 0);
            if (archive == null || !getContext().getPackageName().equals(archive.packageName)) {
                call.reject("更新包不是当前应用");
                return;
            }
            PackageInfo current = manager.getPackageInfo(getContext().getPackageName(), 0);
            long archiveCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? archive.getLongVersionCode() : archive.versionCode;
            long currentCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? current.getLongVersionCode() : current.versionCode;
            if (archiveCode <= currentCode) {
                call.reject("更新包版本不高于当前版本");
                return;
            }
        } catch (Exception error) {
            call.reject("无法校验更新包：" + error.getMessage());
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !getContext().getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent settings = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
                JSObject result = new JSObject();
                result.put("needsPermission", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("无法打开安装权限设置：" + error.getMessage());
            }
            return;
        }

        try {
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apk
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("needsPermission", false);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("无法启动安装程序：" + error.getMessage());
        }
    }
}
