package io.ghrd.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(
    name = "FileSaver",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class FileSaverPlugin extends Plugin {
    private static final String DOWNLOAD_SUBDIR = "GHReleaseDownloader";
    private static final String NOTIFICATION_CHANNEL = "ghrd-downloads";
    private static final long STALE_TEMP_MS = 24L * 60 * 60 * 1000;
    private static final String LOG_DIR = "logs";
    private static final String LOG_FILE = "runtime.log";
    private static final long LOG_MAX_BYTES = 512L * 1024L;
    private static final int LOG_MAX_LINES = 1000;
    private static final int LOG_MAX_LINE_CHARS = 64 * 1024;
    private final Map<String, WriteSession> sessions = new ConcurrentHashMap<>();

    private static File runtimeLogFile(Context context) {
        File dir = new File(context.getApplicationContext().getFilesDir(), LOG_DIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, LOG_FILE);
    }

    private static void trimRuntimeLog(File file) {
        try {
            if (file.length() <= LOG_MAX_BYTES) return;
            List<String> lines = new ArrayList<>();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (!line.isEmpty()) lines.add(line);
                }
            }
            List<String> kept = new ArrayList<>();
            long bytes = 0;
            for (int i = lines.size() - 1; i >= 0 && kept.size() < LOG_MAX_LINES; i -= 1) {
                String line = lines.get(i);
                long size = line.getBytes(StandardCharsets.UTF_8).length + 1L;
                if (bytes + size > LOG_MAX_BYTES && !kept.isEmpty()) break;
                kept.add(line);
                bytes += size;
            }
            StringBuilder out = new StringBuilder();
            for (int i = kept.size() - 1; i >= 0; i -= 1) {
                out.append(kept.get(i)).append('\n');
            }
            File tmp = new File(file.getParentFile(), file.getName() + ".tmp");
            try (FileOutputStream stream = new FileOutputStream(tmp)) {
                stream.write(out.toString().getBytes(StandardCharsets.UTF_8));
                stream.flush();
            }
            if (!tmp.renameTo(file)) {
                try (FileOutputStream stream = new FileOutputStream(file, false)) {
                    stream.write(out.toString().getBytes(StandardCharsets.UTF_8));
                    stream.flush();
                }
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
        } catch (Exception ignored) {
            // log trimming is best effort
        }
    }

    /** Append one JSON line immediately so logs survive force-kill/crash. */
    public static synchronized void appendLogLine(Context context, String line) {
        if (context == null || line == null) return;
        String clean = line.replace("\r", " ").replace("\n", " ").trim();
        if (clean.isEmpty() || clean.length() > LOG_MAX_LINE_CHARS) return;
        try {
            File file = runtimeLogFile(context);
            try (FileOutputStream out = new FileOutputStream(file, true)) {
                out.write(clean.getBytes(StandardCharsets.UTF_8));
                out.write('\n');
                out.flush();
            }
            trimRuntimeLog(file);
        } catch (Exception ignored) {
            // logging must never crash the app
        }
    }

    @PluginMethod
    public void appendLog(PluginCall call) {
        String line = call.getString("line", "");
        if (line == null) line = "";
        if (line.length() > LOG_MAX_LINE_CHARS) {
            call.reject("日志内容过长");
            return;
        }
        appendLogLine(getContext(), line);
        call.resolve();
    }

    @PluginMethod
    public void readLog(PluginCall call) {
        JSObject result = new JSObject();
        try {
            File file = runtimeLogFile(getContext());
            if (!file.exists() || file.length() == 0) {
                result.put("text", "");
                call.resolve(result);
                return;
            }
            try (InputStream in = new FileInputStream(file)) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int read;
                long total = 0;
                while ((read = in.read(chunk)) != -1) {
                    total += read;
                    if (total > LOG_MAX_BYTES + 64L * 1024L) break;
                    buffer.write(chunk, 0, read);
                }
                result.put("text", new String(buffer.toByteArray(), StandardCharsets.UTF_8));
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "读取日志失败" : error.getMessage());
        }
    }

    @PluginMethod
    public void clearLog(PluginCall call) {
        try {
            File file = runtimeLogFile(getContext());
            if (file.exists() && !file.delete()) {
                call.reject("清空日志失败");
                return;
            }
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "清空日志失败" : error.getMessage());
        }
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
            return;
        }
        postNotification(call);
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        if (getPermissionState("notifications") != PermissionState.GRANTED) {
            call.resolve();
            return;
        }
        postNotification(call);
    }

    private void postNotification(PluginCall call) {
        try {
            Context context = getContext();
            String title = call.getString("title", "");
            String body = call.getString("body", "");
            if (title == null || title.trim().isEmpty()) title = "GH Release Downloader";
            if (body == null) body = "";
            if (title.length() > 120) title = title.substring(0, 120);
            if (body.length() > 600) body = body.substring(0, 600);

            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) {
                call.resolve();
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                    NOTIFICATION_CHANNEL,
                    "下载通知",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                channel.setDescription("下载完成与校验结果");
                manager.createNotificationChannel(channel);
            }

            Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, NOTIFICATION_CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT);
            if (launch != null) {
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
                builder.setContentIntent(PendingIntent.getActivity(context, 0, launch, flags));
            }
            NotificationManagerCompat.from(context).notify(
                (int) (System.currentTimeMillis() & 0x7fffffff),
                builder.build()
            );
            call.resolve();
        } catch (Exception error) {
            call.resolve();
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        String target = call.getString("target", "");
        if (target == null) target = "";
        target = target.trim();
        String suppliedName = call.getString("fileName", "");
        if (suppliedName == null) suppliedName = "";
        if (target.isEmpty()) {
            call.reject("文件路径为空");
            return;
        }
        try {
            Context context = getContext();
            ContentResolver resolver = context.getContentResolver();
            Uri uri = resolveOpenUri(context, resolver, target, suppliedName);
            if (uri == null) {
                call.reject("找不到要打开的文件，可能已被移动或删除");
                return;
            }
            String name = queryDisplayName(resolver, uri);
            if (name == null || name.isEmpty()) name = suppliedName.trim();
            String mime = resolver.getType(uri);
            if (mime == null || mime.isEmpty() || "application/octet-stream".equals(mime)) {
                mime = mimeFromName(name);
            }
            if (mime == null || mime.isEmpty()) mime = "*/*";
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, mime);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException missing) {
            call.reject("没有可打开此文件的应用");
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "无法打开文件" : error.getMessage());
        }
    }

    @PluginMethod
    public void deleteFile(PluginCall call) {
        String target = call.getString("target", "");
        if (target == null) target = "";
        target = target.trim();
        if (target.isEmpty()) {
            call.reject("文件路径为空");
            return;
        }
        try {
            Context context = getContext();
            ContentResolver resolver = context.getContentResolver();
            if (target.startsWith("content://")) {
                Uri uri = Uri.parse(target);
                if (!isAllowedExternalMediaUri(uri) || !isAllowedMediaUri(resolver, uri)) {
                    // The media row may already be gone (file removed by a
                    // cleaner, file manager or the user). Treat that as a
                    // successful cleanup so the finished task can be removed.
                    if (isAllowedExternalMediaUri(uri) && !mediaItemExists(resolver, uri)) {
                        call.resolve();
                        return;
                    }
                    call.reject("不允许删除下载目录之外的文件");
                    return;
                }
                long mediaId;
                try {
                    mediaId = ContentUris.parseId(uri);
                } catch (Exception error) {
                    call.reject("不允许删除下载目录之外的媒体项");
                    return;
                }
                int deleted;
                try {
                    deleted = resolver.delete(uri, null, null);
                } catch (SecurityException error) {
                    // Some OEM providers reject item-URI deletes even for an
                    // app-owned download. Retry through the Downloads collection.
                    deleted = resolver.delete(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                        MediaStore.MediaColumns._ID + " = ?",
                        new String[]{String.valueOf(mediaId)}
                    );
                }
                if (deleted <= 0) {
                    if (!mediaItemExists(resolver, uri)) {
                        call.resolve();
                        return;
                    }
                    call.reject("删除文件失败，可能没有权限或文件正在使用");
                    return;
                }
                call.resolve();
                return;
            }
            File file = resolveDeleteFile(context, target);
            if (file == null) {
                call.reject("不允许删除下载目录之外的文件");
                return;
            }
            if (file.exists() && !file.delete()) {
                call.reject("删除文件失败");
                return;
            }
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "删除文件失败" : error.getMessage());
        }
    }

    private File resolveDeleteFile(Context context, String target) {
        String path = target;
        if (path.startsWith("file://")) {
            path = Uri.parse(path).getPath();
        }
        if (path == null || path.isEmpty()) return null;
        File file = new File(path);
        if (!file.isAbsolute()) {
            String relative = path.replace('\\', '/');
            String prefix = "下载/" + DOWNLOAD_SUBDIR + "/";
            String englishPrefix = "Download/" + DOWNLOAD_SUBDIR + "/";
            if (relative.startsWith(prefix)) relative = relative.substring(prefix.length());
            else if (relative.startsWith(englishPrefix)) relative = relative.substring(englishPrefix.length());
            else if (relative.startsWith(DOWNLOAD_SUBDIR + "/")) relative = relative.substring(DOWNLOAD_SUBDIR.length() + 1);
            if (relative.contains("..") || relative.startsWith("/")) return null;
            File base = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), DOWNLOAD_SUBDIR);
            file = new File(base, relative);
        }
        File downloads = new File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            DOWNLOAD_SUBDIR
        );
        return isInside(downloads, file) ? file : null;
    }

    private Uri resolveOpenUri(Context context, ContentResolver resolver, String target, String suppliedName) {
        if (target.startsWith("content://")) {
            Uri uri = Uri.parse(target);
            if (isAllowedExternalMediaUri(uri) && isAllowedMediaUri(resolver, uri)) {
                return uri;
            }
            return null;
        }
        if (target.startsWith("file://")) {
            String path = Uri.parse(target).getPath();
            if (path == null) return null;
            File file = new File(path);
            if (!file.isFile() || !isAllowedOpenFile(context, file)) return null;
            return fileUri(context, file);
        }
        File direct = new File(target);
        if (direct.isAbsolute() && direct.isFile()) {
            if (!isAllowedOpenFile(context, direct)) return null;
            return fileUri(context, direct);
        }
        String relative = target.replace('\\', '/');
        String prefix = "下载/" + DOWNLOAD_SUBDIR + "/";
        String englishPrefix = "Download/" + DOWNLOAD_SUBDIR + "/";
        if (relative.startsWith(prefix)) relative = relative.substring(prefix.length());
        else if (relative.startsWith(englishPrefix)) relative = relative.substring(englishPrefix.length());
        else if (relative.startsWith(DOWNLOAD_SUBDIR + "/")) relative = relative.substring(DOWNLOAD_SUBDIR.length() + 1);
        if (!relative.contains("..") && !relative.startsWith("/")) {
            File base = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), DOWNLOAD_SUBDIR);
            File legacy = new File(base, relative);
            if (legacy.isFile()) return fileUri(context, legacy);
        }
        String name = suppliedName.trim();
        if (name.isEmpty()) {
            int slash = relative.lastIndexOf('/');
            name = slash >= 0 ? relative.substring(slash + 1) : relative;
        }
        if (!name.isEmpty()) {
            String relDir = "Download/" + DOWNLOAD_SUBDIR + "/";
            int slash = relative.lastIndexOf('/');
            if (slash > 0) relDir += relative.substring(0, slash + 1);
            String selection = MediaStore.MediaColumns.DISPLAY_NAME + "=? AND "
                + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?";
            List<String> args = new ArrayList<>();
            args.add(name);
            args.add(relDir + "%");
            try (Cursor cursor = resolver.query(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                new String[]{MediaStore.MediaColumns._ID},
                selection,
                args.toArray(new String[0]),
                MediaStore.MediaColumns.DATE_MODIFIED + " DESC"
            )) {
                if (cursor != null && cursor.moveToFirst()) {
                    return ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cursor.getLong(0));
                }
            } catch (Exception ignored) {
                // fall back to an error below
            }
        }
        return null;
    }

    private boolean isAllowedMediaUri(ContentResolver resolver, Uri uri) {
        String relativePath = null;
        try (Cursor cursor = resolver.query(
            uri,
            new String[]{MediaStore.MediaColumns.RELATIVE_PATH},
            null,
            null,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) relativePath = cursor.getString(0);
        } catch (Exception error) {
            return false;
        }
        String normalized = relativePath == null ? "" : relativePath.replace('\\', '/');
        return normalized.equals("Download/" + DOWNLOAD_SUBDIR)
            || normalized.startsWith("Download/" + DOWNLOAD_SUBDIR + "/");
    }

    /**
     * MediaStore may hand back /external/downloads/<id> or /external/file/<id>.
     * The RELATIVE_PATH check still limits both forms to our download folder.
     */
    private boolean isAllowedExternalMediaUri(Uri uri) {
        if (!"media".equals(uri.getAuthority())) return false;
        List<String> segments = uri.getPathSegments();
        if (segments == null || segments.size() < 3) return false;
        String volume = segments.get(0);
        return "external".equals(volume) || "external_primary".equals(volume);
    }

    private boolean mediaItemExists(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(
            uri,
            new String[]{MediaStore.MediaColumns._ID},
            null,
            null,
            null
        )) {
            return cursor != null && cursor.moveToFirst();
        } catch (Exception error) {
            // Cannot confirm; keep the protective path and report failure.
            return true;
        }
    }

    private static boolean isInside(File parent, File child) {
        try {
            String base = parent.getCanonicalPath() + File.separator;
            String target = child.getCanonicalPath();
            return target.startsWith(base);
        } catch (IOException ignored) {
            return false;
        }
    }

    private boolean isAllowedOpenFile(Context context, File file) {
        File downloads = new File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            DOWNLOAD_SUBDIR
        );
        File updates = new File(context.getFilesDir(), "updates");
        return isInside(downloads, file) || isInside(updates, file);
    }

    private Uri fileUri(Context context, File file) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            return FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
        }
        return Uri.fromFile(file);
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null) return name;
            }
        } catch (Exception ignored) {
            // display name is optional
        }
        return "";
    }

    private String mimeFromName(String name) {
        if (name == null) return "";
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".apk")) return "application/vnd.android.package-archive";
        if (lower.endsWith(".zip")) return "application/zip";
        if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz") || lower.endsWith(".gz")) return "application/gzip";
        if (lower.endsWith(".7z")) return "application/x-7z-compressed";
        if (lower.endsWith(".rar")) return "application/vnd.rar";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".log")) return "text/plain";
        if (lower.endsWith(".json")) return "application/json";
        int dot = lower.lastIndexOf('.');
        if (dot >= 0 && dot < lower.length() - 1) {
            String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(lower.substring(dot + 1));
            if (mime != null) return mime;
        }
        return "";
    }

    private static final class WriteSession {
        final File temp;
        final FileOutputStream out;
        final MessageDigest digest;
        final String fileName;
        final String relativePath;
        final String mimeType;

        WriteSession(File temp, FileOutputStream out, MessageDigest digest, String fileName, String relativePath, String mimeType) {
            this.temp = temp;
            this.out = out;
            this.digest = digest;
            this.fileName = fileName;
            this.relativePath = relativePath;
            this.mimeType = mimeType;
        }
    }

    @Override
    protected void handleOnDestroy() {
        for (WriteSession session : sessions.values()) {
            closeQuietly(session.out);
            if (session.temp != null) session.temp.delete();
        }
        sessions.clear();
        super.handleOnDestroy();
    }

    private File pendingDir() {
        return new File(getContext().getCacheDir(), "pending-downloads");
    }

    private void cleanupStaleTempFiles() {
        File dir = pendingDir();
        File[] files = dir.listFiles();
        if (files == null) return;
        long now = System.currentTimeMillis();
        for (File file : files) {
            if (file.isFile() && now - file.lastModified() > STALE_TEMP_MS) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }

    private String safeDownloadName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty() || name.length() > 200 || name.equals(".") || name.equals("..")
            || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.contains("..")
            || name.indexOf('\0') >= 0 || name.matches(".*[\\x00-\\x1f].*")) {
            throw new IllegalArgumentException("文件名无效");
        }
        return name;
    }

    private String safeRelativePath(String raw) {
        String value = raw == null ? "" : raw.trim().replace('\\', '/');
        if (value.isEmpty()) return "";
        if (value.startsWith("/") || value.contains("..")) {
            throw new IllegalArgumentException("保存路径无效");
        }
        String[] parts = value.split("/+");
        StringBuilder normalized = new StringBuilder();
        for (String part : parts) {
            if (part.isEmpty()) continue;
            if (part.equals(".") || part.equals("..") || part.indexOf('\0') >= 0
                || part.matches(".*[\\x00-\\x1f].*")) {
                throw new IllegalArgumentException("保存路径无效");
            }
            if (normalized.length() > 0) normalized.append('/');
            normalized.append(part);
        }
        return normalized.toString();
    }

    private static void closeQuietly(OutputStream out) {
        if (out == null) return;
        try {
            out.close();
        } catch (Exception ignored) {
            // best effort
        }
    }

    @PluginMethod
    public void beginWrite(PluginCall call) {
        final String fileName;
        final String relativePath;
        try {
            fileName = safeDownloadName(call.getString("fileName", ""));
            relativePath = safeRelativePath(call.getString("relativePath", ""));
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (mimeType == null || mimeType.isEmpty()) mimeType = "application/octet-stream";

        try {
            cleanupStaleTempFiles();
            File dir = pendingDir();
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建临时目录");
            String sessionId = UUID.randomUUID().toString();
            File temp = new File(dir, sessionId + ".part");
            FileOutputStream out = new FileOutputStream(temp);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            sessions.put(sessionId, new WriteSession(temp, out, digest, fileName, relativePath, mimeType));
            JSObject result = new JSObject();
            result.put("sessionId", sessionId);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "无法开始保存文件" : error.getMessage());
        }
    }

    @PluginMethod
    public void appendWrite(PluginCall call) {
        String sessionId = call.getString("sessionId", "");
        WriteSession session = sessionId == null ? null : sessions.get(sessionId);
        if (session == null) {
            call.reject("写入会话不存在");
            return;
        }
        String data = call.getString("data", "");
        if (data == null) data = "";
        final byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (Exception error) {
            call.reject("数据块格式无效");
            return;
        }
        try {
            session.out.write(bytes);
            session.digest.update(bytes);
            call.resolve();
        } catch (IOException error) {
            call.reject(error.getMessage() == null ? "写入临时文件失败" : error.getMessage());
        }
    }

    @PluginMethod
    public void finishWrite(PluginCall call) {
        String sessionId = call.getString("sessionId", "");
        WriteSession session = sessionId == null ? null : sessions.remove(sessionId);
        if (session == null) {
            call.reject("写入会话不存在");
            return;
        }
        try {
            try {
                session.out.flush();
            } finally {
                closeQuietly(session.out);
            }
            String digest = toHex(session.digest.digest());
            JSObject result;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                result = publishWithMediaStore(session);
            } else {
                result = publishLegacy(session);
            }
            result.put("digest", digest);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "保存文件失败" : error.getMessage());
        } finally {
            //noinspection ResultOfMethodCallIgnored
            session.temp.delete();
        }
    }

    @PluginMethod
    public void abortWrite(PluginCall call) {
        String sessionId = call.getString("sessionId", "");
        WriteSession session = sessionId == null ? null : sessions.remove(sessionId);
        if (session != null) {
            closeQuietly(session.out);
            //noinspection ResultOfMethodCallIgnored
            session.temp.delete();
        }
        JSObject result = new JSObject();
        result.put("aborted", true);
        call.resolve(result);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            out.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        }
        return out.toString();
    }

    private void copyFile(File source, OutputStream out) throws IOException {
        try (InputStream in = new FileInputStream(source)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            out.flush();
        }
    }

    private JSObject publishWithMediaStore(WriteSession session) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, session.fileName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, session.mimeType);
        String relative = Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR;
        if (!session.relativePath.isEmpty()) relative += "/" + session.relativePath;
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, relative);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("无法创建下载文件");
        try {
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("无法写入下载文件");
                copyFile(session.temp, out);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
        } catch (Exception error) {
            try {
                resolver.delete(uri, null, null);
            } catch (Exception ignored) {
                // best effort cleanup
            }
            if (error instanceof IOException) throw (IOException) error;
            throw new IOException(error.getMessage() == null ? "保存文件失败" : error.getMessage());
        }

        String storedName = session.fileName;
        try (Cursor cursor = resolver.query(uri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String actual = cursor.getString(0);
                if (actual != null && !actual.isEmpty()) storedName = actual;
            }
        } catch (Exception ignored) {
            // use requested name as fallback
        }
        String relativeDisplay = "下载/" + DOWNLOAD_SUBDIR;
        if (!session.relativePath.isEmpty()) relativeDisplay += "/" + session.relativePath;
        JSObject result = new JSObject();
        result.put("path", relativeDisplay + "/" + storedName);
        result.put("fileName", storedName);
        result.put("uri", uri.toString());
        return result;
    }

    private JSObject publishLegacy(WriteSession session) throws IOException {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
            != PackageManager.PERMISSION_GRANTED) {
            throw new IOException("请在系统设置中授予存储权限后重试");
        }
        File base = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(base, DOWNLOAD_SUBDIR + (session.relativePath.isEmpty() ? "" : "/" + session.relativePath));
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建下载目录");
        File target = new File(dir, session.fileName);
        try (FileOutputStream out = new FileOutputStream(target)) {
            copyFile(session.temp, out);
        }
        JSObject result = new JSObject();
        result.put("path", "下载/" + DOWNLOAD_SUBDIR + (session.relativePath.isEmpty() ? "" : "/" + session.relativePath) + "/" + session.fileName);
        result.put("fileName", session.fileName);
        result.put("uri", target.getAbsolutePath());
        return result;
    }

    private String safeFileName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (!name.matches("(?i)^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\\.(txt|json)$")) {
            throw new IllegalArgumentException("文件名无效，仅支持 txt / json");
        }
        return name;
    }

    @PluginMethod
    public void saveText(PluginCall call) {
        final String fileName;
        try {
            fileName = safeFileName(call.getString("fileName", ""));
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        String content = call.getString("content", "");
        if (content == null) content = "";
        String mimeType = call.getString("mimeType", "text/plain");
        if (mimeType == null || mimeType.isEmpty()) mimeType = "text/plain";
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                saveWithMediaStore(call, fileName, mimeType, bytes);
            } else {
                saveLegacy(call, fileName, bytes);
            }
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "保存文件失败" : error.getMessage());
        }
    }

    private void saveWithMediaStore(PluginCall call, String fileName, String mimeType, byte[] bytes) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("无法创建下载文件");
        try {
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("无法写入下载文件");
                out.write(bytes);
                out.flush();
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
        } catch (Exception error) {
            try {
                resolver.delete(uri, null, null);
            } catch (Exception ignored) {
                // best effort cleanup
            }
            if (error instanceof IOException) throw (IOException) error;
            throw new IOException(error.getMessage() == null ? "保存文件失败" : error.getMessage());
        }

        String storedName = fileName;
        try (Cursor cursor = resolver.query(uri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String actual = cursor.getString(0);
                if (actual != null && !actual.isEmpty()) storedName = actual;
            }
        } catch (Exception ignored) {
            // use requested name as fallback
        }
        JSObject result = new JSObject();
        result.put("path", "下载/" + DOWNLOAD_SUBDIR + "/" + storedName);
        result.put("fileName", storedName);
        result.put("uri", uri.toString());
        call.resolve(result);
    }

    private void saveLegacy(PluginCall call, String fileName, byte[] bytes) throws IOException {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
            != PackageManager.PERMISSION_GRANTED) {
            call.reject("请在系统设置中授予存储权限后重试");
            return;
        }
        File base = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(base, DOWNLOAD_SUBDIR);
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建下载目录");
        File target = new File(dir, fileName);
        try (FileOutputStream out = new FileOutputStream(target)) {
            out.write(bytes);
            out.flush();
        }
        JSObject result = new JSObject();
        result.put("path", "下载/" + DOWNLOAD_SUBDIR + "/" + fileName);
        result.put("fileName", fileName);
        result.put("uri", target.getAbsolutePath());
        call.resolve(result);
    }
}
