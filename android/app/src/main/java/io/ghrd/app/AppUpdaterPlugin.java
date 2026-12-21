package io.ghrd.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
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
                || host.equals("api.github.com")
                || host.endsWith(".githubusercontent.com");
        } catch (Exception ignored) {
            return false;
        }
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

        executor.execute(() -> {
            HttpURLConnection connection = null;
            File part = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建更新目录");
                File target = new File(dir, fileName);
                part = new File(dir, fileName + ".part");
                if (part.exists() && !part.delete()) throw new IOException("无法清理旧的更新文件");

                URL current = new URL(url);
                HttpURLConnection response = null;
                for (int redirect = 0; redirect <= 5; redirect += 1) {
                    if (!isAllowedUpdateUrl(current.toString())) throw new IOException("更新地址不受信任");
                    HttpURLConnection candidate = (HttpURLConnection) current.openConnection();
                    candidate.setInstanceFollowRedirects(false);
                    candidate.setConnectTimeout(15000);
                    candidate.setReadTimeout(30000);
                    candidate.setRequestProperty("User-Agent", "GHRD-Android/" + BuildConfig.VERSION_NAME);
                    candidate.setRequestProperty("Accept", "application/octet-stream");
                    int code = candidate.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String location = candidate.getHeaderField("Location");
                        candidate.disconnect();
                        if (location == null || location.isEmpty()) throw new IOException("更新重定向缺少目标地址");
                        current = new URL(current, location);
                        continue;
                    }
                    if (code != 200) {
                        candidate.disconnect();
                        throw new IOException("更新下载失败（HTTP " + code + "）");
                    }
                    response = candidate;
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
                if (target.exists() && !target.delete()) throw new IOException("无法替换旧的更新包");
                if (!part.renameTo(target)) throw new IOException("无法保存更新包");
                part = null;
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
            } catch (Exception error) {
                if (part != null) part.delete();
                String message = error.getMessage() == null ? "更新下载失败" : error.getMessage();
                emitError(message);
                mainHandler.post(() -> call.reject(message));
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        String rawPath = call.getString("path", "");
        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("更新包路径为空");
            return;
        }
        File dir = new File(getContext().getCacheDir(), "updates");
        File apk = new File(rawPath);
        if (!apk.isFile() || !apk.getName().endsWith(".apk") || !isInside(dir, apk)) {
            call.reject("更新包不存在或路径无效");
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
