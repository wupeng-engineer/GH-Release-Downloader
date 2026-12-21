package io.ghrd.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {
    private static final String DOWNLOAD_SUBDIR = "GHReleaseDownloader";

    private String safeFileName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (!name.matches("^[A-Za-z0-9._-]+\\.txt$")) {
            throw new IllegalArgumentException("日志文件名无效");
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
