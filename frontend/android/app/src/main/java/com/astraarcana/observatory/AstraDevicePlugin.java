package com.astraarcana.observatory;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Two things a browser does that an Android WebView does not: print a page
 * (window.print is a no-op) and read the clipboard (always refused).
 */
@CapacitorPlugin(name = "AstraDevice")
public class AstraDevicePlugin extends Plugin {

    /** Held while a job is being laid out, or the page is collected mid-print. */
    private WebView printView;

    /** Open Android's print screen, which includes "Save as PDF". */
    @PluginMethod
    public void print(PluginCall call) {
        String html = call.getString("html");
        String title = call.getString("title", "Blood Rite");
        if (html == null) {
            call.reject("html is required");
            return;
        }
        getActivity().runOnUiThread(() -> {
            WebView view = new WebView(getActivity());
            printView = view;
            // Scripts stay off and there is no base URL: the page is a finished
            // document and gets no access to the app or the network.
            view.getSettings().setBlockNetworkLoads(true);
            view.setWebViewClient(new WebViewClient() {
                private boolean started;

                @Override
                public void onPageFinished(WebView v, String url) {
                    if (started) return;
                    started = true;
                    try {
                        PrintManager manager =
                            (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        manager.print(title, v.createPrintDocumentAdapter(title),
                            new PrintAttributes.Builder().build());
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("Printing is not available", e);
                    }
                }
            });
            view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }

    /** Clipboard text, read only when the reader taps Paste. */
    @PluginMethod
    public void readClipboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ClipboardManager manager =
                (ClipboardManager) getActivity().getSystemService(Context.CLIPBOARD_SERVICE);
            ClipData clip = manager == null ? null : manager.getPrimaryClip();
            CharSequence text = clip == null || clip.getItemCount() == 0
                ? "" : clip.getItemAt(0).coerceToText(getActivity());
            JSObject out = new JSObject();
            out.put("text", text == null ? "" : text.toString());
            call.resolve(out);
        });
    }
}
