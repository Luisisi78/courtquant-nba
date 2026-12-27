package com.courtquant.nba;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {

    private static final int REQUEST_SAVE = 1;
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/www/index.html";

    private WebView web;
    private String pendingReport;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            pendingReport = savedInstanceState.getString("report");
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#080d16"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#080d16"));
        root.addView(web);
        setContentView(root);

        // Android 15+ dibuja de borde a borde: dejar libres las barras del sistema y el teclado.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        // Sirve los assets por https para que localStorage y fetch funcionen como en la web.
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                    // No hay navegador disponible.
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(START_URL);
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void exportReport(String filename, String text) {
            String safeName = filename.replaceAll("[^A-Za-z0-9._-]", "_");
            runOnUiThread(() -> new AlertDialog.Builder(MainActivity.this)
                    .setTitle("Reporte IA")
                    .setMessage(safeName)
                    .setPositiveButton("Compartir", (d, w) -> share(safeName, text))
                    .setNegativeButton("Guardar", (d, w) -> save(safeName, text))
                    .setNeutralButton("Cancelar", null)
                    .show());
        }
    }

    private void share(String filename, String text) {
        try {
            File dir = new File(getCacheDir(), "reports");
            if (!dir.isDirectory() && !dir.mkdirs()) {
                throw new IOException("No se pudo crear la carpeta");
            }
            File file = new File(dir, filename);
            try (OutputStream out = new FileOutputStream(file)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".files", file);
            Intent send = new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(filename, uri));
            startActivity(Intent.createChooser(send, "Compartir reporte"));
        } catch (IOException | RuntimeException e) {
            toast("No se pudo compartir el reporte");
        }
    }

    private void save(String filename, String text) {
        pendingReport = text;
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_TITLE, filename);
        try {
            startActivityForResult(create, REQUEST_SAVE);
        } catch (ActivityNotFoundException e) {
            toast("No hay un gestor de archivos disponible");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_SAVE) {
            return;
        }
        if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingReport != null) {
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out == null) {
                    throw new IOException("Destino no disponible");
                }
                out.write(pendingReport.getBytes(StandardCharsets.UTF_8));
                toast("Reporte guardado");
            } catch (IOException | RuntimeException e) {
                toast("No se pudo guardar el reporte");
            }
        }
        pendingReport = null;
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
        outState.putString("report", pendingReport);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Desde otra pestaña, "atrás" vuelve a la cartelera; desde la cartelera, sale.
        web.evaluateJavascript(
                "(function(){var t=document.getElementById('tab-slate');"
                        + "if(t&&!t.classList.contains('is-active')){t.click();return true;}return false;})()",
                handled -> {
                    if (!"true".equals(handled)) {
                        finish();
                    }
                });
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
