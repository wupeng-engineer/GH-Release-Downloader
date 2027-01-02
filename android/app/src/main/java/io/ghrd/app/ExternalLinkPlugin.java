package io.ghrd.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ExternalLink")
public class ExternalLinkPlugin extends Plugin {
    @PluginMethod
    public void openQQGroup(PluginCall call) {
        String group = call.getString("group", "");
        if (group == null) group = "";
        group = group.trim();
        if (!group.matches("\\d{5,15}")) {
            call.reject("QQ 群号无效");
            return;
        }
        String url = "mqqapi://card/show_pslcard?src_type=internal&version=1&uin="
            + group
            + "&card_type=group&source=qrcode";
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException missing) {
            call.reject("未安装 QQ 或 QQ 不支持打开群名片", "NO_QQ");
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "无法打开 QQ" : error.getMessage());
        }
    }
}
