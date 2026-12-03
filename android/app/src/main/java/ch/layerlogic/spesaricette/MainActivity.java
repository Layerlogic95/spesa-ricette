package ch.layerlogic.spesaricette;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** App Android: mostra la web app servita dall'add-on Home Assistant. */
public class MainActivity extends Activity {
    private static final String PREFS = "spesa";
    private static final String KEY_URL = "server_url";
    private WebView web;
    private SharedPreferences prefs;
    private boolean dialogOpen = false;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        getWindow().setStatusBarColor(Color.parseColor("#e1251b"));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#e1251b"));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        // Android 15+: l'app occupa tutto lo schermo, lascio spazio a barra di stato, navigazione e tastiera
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets b = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, b.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                Uri base = Uri.parse(serverUrl());
                if (base.getHost() != null && base.getHost().equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showOffline(String.valueOf(err.getDescription()));
            }
        });

        if (serverUrl().isEmpty()) askServer(false);
        else web.loadUrl(serverUrl());
    }

    private String serverUrl() { return prefs.getString(KEY_URL, ""); }

    private static String clean(String in) {
        String u = in.trim();
        if (u.isEmpty()) return "";
        if (!u.startsWith("http://") && !u.startsWith("https://")) u = "http://" + u;
        Uri p = Uri.parse(u);
        if (p.getPort() == -1 && "http".equals(p.getScheme())) u = p.getScheme() + "://" + p.getHost() + ":8095" + (p.getPath() == null ? "" : p.getPath());
        if (!u.endsWith("/")) u += "/";
        return u;
    }

    private void askServer(boolean cancelable) {
        if (dialogOpen) return;
        dialogOpen = true;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad / 2, pad, 0);
        TextView help = new TextView(this);
        help.setText("Indirizzo del tuo Home Assistant con la porta dell'add-on.\nEsempi:\n• a casa: 192.168.1.50:8095\n• fuori casa (Tailscale): 100.x.y.z:8095");
        box.addView(help);
        EditText in = new EditText(this);
        in.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        in.setHint("192.168.1.50:8095");
        in.setText(serverUrl());
        box.addView(in);
        AlertDialog.Builder b = new AlertDialog.Builder(this)
                .setTitle("Server Spesa Ricette")
                .setView(box)
                .setCancelable(cancelable)
                .setPositiveButton("Salva", (d, w) -> {
                    dialogOpen = false;
                    String u = clean(in.getText().toString());
                    if (u.isEmpty()) { askServer(cancelable); return; }
                    prefs.edit().putString(KEY_URL, u).apply();
                    web.loadUrl(u);
                });
        if (cancelable) b.setNegativeButton("Annulla", (d, w) -> dialogOpen = false);
        b.setOnDismissListener(d -> dialogOpen = false);
        b.show();
    }

    private void showOffline(String why) {
        if (dialogOpen) return;
        dialogOpen = true;
        web.loadData("<html><body style='background:#e1251b'></body></html>", "text/html", "utf-8");
        new AlertDialog.Builder(this)
                .setTitle("Server non raggiungibile")
                .setMessage("Non riesco ad aprire " + serverUrl() + "\n\n(" + why + ")\n\nSei connesso al Wi-Fi di casa o a Tailscale?")
                .setCancelable(false)
                .setPositiveButton("Riprova", (d, w) -> { dialogOpen = false; web.loadUrl(serverUrl()); })
                .setNeutralButton("Cambia indirizzo", (d, w) -> { dialogOpen = false; askServer(true); })
                .show();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    /** Funzioni chiamabili dalla pagina: window.AndroidApp.copy(...) e .changeServer() */
    class Bridge {
        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("Lista della spesa", text));
                Toast.makeText(MainActivity.this, "Lista copiata", Toast.LENGTH_SHORT).show();
            });
        }

        @JavascriptInterface
        public void changeServer() { runOnUiThread(() -> askServer(true)); }

        @JavascriptInterface
        public String server() { return serverUrl(); }
    }
}
