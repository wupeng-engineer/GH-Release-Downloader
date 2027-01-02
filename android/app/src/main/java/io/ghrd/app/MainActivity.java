package io.ghrd.app;

import android.content.Context;
import android.os.Bundle;
import android.os.Process;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(ExternalLinkPlugin.class);
        final Context appContext = getApplicationContext();
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                long now = System.currentTimeMillis();
                JSONObject entry = new JSONObject();
                entry.put("id", "crash-" + now + "-" + thread.getId());
                entry.put("ts", now);
                entry.put("time", new SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(new Date(now)));
                entry.put("level", "e");
                entry.put("tag", "Android");
                String message = error.getClass().getName()
                    + (error.getMessage() == null ? "" : ": " + error.getMessage());
                if (message.length() > 2000) message = message.substring(0, 2000) + "…";
                entry.put("message", "应用未捕获异常 · " + message);
                StringWriter buffer = new StringWriter();
                error.printStackTrace(new PrintWriter(buffer));
                String trace = buffer.toString();
                if (trace.length() > 12000) trace = trace.substring(0, 12000) + "\n…";
                entry.put("sub", trace);
                FileSaverPlugin.appendLogLine(appContext, entry.toString());
            } catch (Throwable ignored) {
                // crash logging must not interfere with normal crash handling
            }
            if (previous != null) {
                previous.uncaughtException(thread, error);
            } else {
                Process.killProcess(Process.myPid());
                System.exit(10);
            }
        });
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null || bridge.getWebView() == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                bridge.getWebView().evaluateJavascript(
                    "(function(){try{var e=new Event('ghrd:back',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;}catch(err){return false;}})()",
                    handled -> {
                        if (!"true".equals(handled)) {
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            setEnabled(true);
                        }
                    }
                );
            }
        });
    }
}
