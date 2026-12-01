package com.surgerypractice.app;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.face.Face;
import com.google.mlkit.vision.face.FaceDetection;
import com.google.mlkit.vision.face.FaceDetector;
import com.google.mlkit.vision.face.FaceDetectorOptions;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Native helpers for Case Photos:
 *  - listFolder / readImage: import photos the doctor moved into a gallery
 *    folder (e.g. "Intraoperative Images");
 *  - deleteImages: remove gallery originals after a case is approved
 *    (Android shows its own one-tap confirmation on Android 11+);
 *  - getSharedImages / clearShared: photos shared into the app (WhatsApp → Share);
 *  - analyzeImage: on-device face and text detection (ML Kit, offline) so the
 *    review screen can pre-mark faces, names, UHID and phone numbers.
 * Nothing here sends data off the phone.
 */
@CapacitorPlugin(
    name = "ClinicalPhotos",
    permissions = {
        @Permission(alias = "media", strings = { Manifest.permission.READ_MEDIA_IMAGES }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }),
    }
)
public class ClinicalPhotosPlugin extends Plugin {

    private final List<JSObject> shared = new ArrayList<>();
    private ActivityResultLauncher<IntentSenderRequest> deleteLauncher;
    private PluginCall pendingDelete;

    @Override
    public void load() {
        deleteLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                if (pendingDelete == null) return;
                JSObject ret = new JSObject();
                ret.put("deleted", result.getResultCode() == Activity.RESULT_OK);
                pendingDelete.resolve(ret);
                pendingDelete = null;
            }
        );
        googleLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                PluginCall call = pendingGoogle;
                pendingGoogle = null;
                if (call == null) return;
                if (result.getResultCode() != Activity.RESULT_OK) { call.reject("Google sign-in was cancelled", "CANCELLED"); return; }
                try {
                    resolveGoogle(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData()).getAccessToken());
                } catch (Exception e) {
                    call.reject("Google sign-in failed: " + e.getMessage());
                }
            }
        );
        handleShareIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (handleOAuthRedirect(intent)) return;
        if (handleShareIntent(intent)) {
            JSObject data = new JSObject();
            data.put("count", shared.size());
            notifyListeners("sharedImages", data, true);
        }
    }

    // ---------- Gallery folder ----------

    private String mediaAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "media" : "storage";
    }

    @PluginMethod
    public void listFolder(PluginCall call) {
        if (getPermissionState(mediaAlias()) != PermissionState.GRANTED) {
            requestPermissionForAlias(mediaAlias(), call, "listFolderPermission");
            return;
        }
        doListFolder(call);
    }

    @PermissionCallback
    private void listFolderPermission(PluginCall call) {
        if (getPermissionState(mediaAlias()) == PermissionState.GRANTED) doListFolder(call);
        else call.reject("Photo access was not allowed", "PERMISSION_DENIED");
    }

    private void doListFolder(PluginCall call) {
        String folder = call.getString("folder", "Intraoperative Images");
        Uri collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        String[] projection;
        String selection;
        String[] args;
        if (Build.VERSION.SDK_INT >= 29) {
            projection = new String[] { MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.SIZE };
            selection = MediaStore.Images.Media.RELATIVE_PATH + " LIKE ?";
            args = new String[] { "%" + folder + "/" };
        } else {
            projection = new String[] { MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.SIZE };
            selection = MediaStore.Images.Media.DATA + " LIKE ?";
            args = new String[] { "%/" + folder + "/%" };
        }
        JSArray items = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(collection, projection, selection, args, MediaStore.Images.Media.DATE_ADDED + " ASC")) {
            if (c != null) {
                while (c.moveToNext()) {
                    JSObject o = new JSObject();
                    o.put("uri", Uri.withAppendedPath(collection, String.valueOf(c.getLong(0))).toString());
                    o.put("name", c.getString(1));
                    o.put("size", c.getLong(2));
                    items.put(o);
                }
            }
        } catch (Exception e) {
            call.reject("Could not read the gallery folder: " + e.getMessage());
            return;
        }
        JSObject ret = new JSObject();
        ret.put("items", items);
        call.resolve(ret);
    }

    /** Original bytes (so the web side can read EXIF capture time) as base64. */
    @PluginMethod
    public void readImage(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null) { call.reject("uri is required"); return; }
        new Thread(() -> {
            try (InputStream in = open(uriStr)) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                JSObject ret = new JSObject();
                ret.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                ret.put("mimeType", mimeOf(uriStr));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Could not read photo: " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void deleteImages(PluginCall call) {
        JSArray arr = call.getArray("uris");
        List<Uri> uris = new ArrayList<>();
        try {
            for (int i = 0; i < arr.length(); i++) uris.add(Uri.parse(arr.getString(i)));
        } catch (Exception e) {
            call.reject("Bad uri list");
            return;
        }
        if (uris.isEmpty()) { JSObject r = new JSObject(); r.put("deleted", true); call.resolve(r); return; }
        if (Build.VERSION.SDK_INT >= 30) {
            PendingIntent pi = MediaStore.createDeleteRequest(getContext().getContentResolver(), uris);
            pendingDelete = call;
            deleteLauncher.launch(new IntentSenderRequest.Builder(pi.getIntentSender()).build());
            return;
        }
        // Android 10 and older: delete directly where the app is allowed to.
        int deleted = 0;
        for (Uri u : uris) {
            try { deleted += getContext().getContentResolver().delete(u, null, null); } catch (Exception ignored) { }
        }
        JSObject ret = new JSObject();
        ret.put("deleted", deleted == uris.size());
        call.resolve(ret);
    }

    // ---------- Share into the app ----------

    private boolean handleShareIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        String type = intent.getType();
        if (type == null || !type.startsWith("image/")) return false;
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        } else {
            return false;
        }
        // Copy now: the read permission granted by the sharing app is temporary.
        File dir = new File(getContext().getCacheDir(), "shared");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        for (Uri u : uris) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(getContext().getContentResolver().getType(u));
            File f = new File(dir, UUID.randomUUID() + "." + (ext != null ? ext : "jpg"));
            try (InputStream in = getContext().getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(f)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while (in != null && (n = in.read(buf)) > 0) out.write(buf, 0, n);
                JSObject o = new JSObject();
                o.put("uri", Uri.fromFile(f).toString());
                o.put("name", f.getName());
                shared.add(o);
            } catch (Exception ignored) { }
        }
        intent.setAction(Intent.ACTION_MAIN); // don't re-import on activity recreation
        return !uris.isEmpty();
    }

    @PluginMethod
    public void getSharedImages(PluginCall call) {
        JSArray items = new JSArray();
        for (JSObject o : shared) items.put(o);
        JSObject ret = new JSObject();
        ret.put("items", items);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearShared(PluginCall call) {
        shared.clear();
        File dir = new File(getContext().getCacheDir(), "shared");
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) //noinspection ResultOfMethodCallIgnored
            f.delete();
        call.resolve();
    }

    // ---------- On-device detection ----------

    /**
     * Input: base64 JPEG (already rotated as shown on the review screen).
     * Output: faces and text lines with boxes as fractions (0..1) of the image.
     */
    @PluginMethod
    public void analyzeImage(PluginCall call) {
        String data = call.getString("data");
        if (data == null) { call.reject("data is required"); return; }
        new Thread(() -> {
            FaceDetector faces = null;
            TextRecognizer text = null;
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bmp == null) { call.reject("Not an image"); return; }
                float w = bmp.getWidth();
                float h = bmp.getHeight();
                InputImage img = InputImage.fromBitmap(bmp, 0);

                faces = FaceDetection.getClient(new FaceDetectorOptions.Builder()
                    .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
                    .setMinFaceSize(0.05f)
                    .build());
                text = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);

                List<Face> found = Tasks.await(faces.process(img));
                Text recognised = Tasks.await(text.process(img));

                JSArray faceArr = new JSArray();
                for (Face f : found) faceArr.put(box(f.getBoundingBox(), w, h, null));
                JSArray lineArr = new JSArray();
                for (Text.TextBlock b : recognised.getTextBlocks()) {
                    for (Text.Line l : b.getLines()) {
                        if (l.getBoundingBox() != null) lineArr.put(box(l.getBoundingBox(), w, h, l.getText()));
                    }
                }
                JSObject ret = new JSObject();
                ret.put("faces", faceArr);
                ret.put("lines", lineArr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Detection failed: " + e.getMessage());
            } finally {
                if (faces != null) faces.close();
                if (text != null) text.close();
            }
        }).start();
    }

    // ---------- Cloud storage: sign-in and uploads ----------

    private ActivityResultLauncher<IntentSenderRequest> googleLauncher;
    private PluginCall pendingGoogle;
    private static final String OAUTH_SCHEME = "com.surgerypractice.app";

    /**
     * Google Drive access token for the doctor's own Google account (scope
     * drive.file: the app only sees files it created). Uses Google's native
     * sign-in — Google does not allow its sign-in page inside app web views.
     */
    @PluginMethod
    public void googleAuthorize(PluginCall call) {
        JSArray scopes = call.getArray("scopes");
        List<Scope> list = new ArrayList<>();
        try { for (int i = 0; i < scopes.length(); i++) list.add(new Scope(scopes.getString(i))); } catch (Exception e) { call.reject("Bad scopes"); return; }
        AuthorizationRequest req = AuthorizationRequest.builder().setRequestedScopes(list).build();
        Identity.getAuthorizationClient(getActivity()).authorize(req)
            .addOnSuccessListener(result -> {
                if (result.hasResolution() && result.getPendingIntent() != null) {
                    if (!call.getBoolean("interactive", true)) { call.reject("Sign-in needed", "NEEDS_SIGN_IN"); return; }
                    pendingGoogle = call;
                    googleLauncher.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                } else {
                    resolveGoogle(call, result.getAccessToken());
                }
            })
            .addOnFailureListener(e -> call.reject("Google sign-in failed: " + e.getMessage()));
    }

    private void resolveGoogle(PluginCall call, String token) {
        if (token == null) { call.reject("No access token"); return; }
        JSObject ret = new JSObject();
        ret.put("accessToken", token);
        call.resolve(ret);
    }

    /** Open a sign-in page in the phone's browser (OneDrive, Dropbox). */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) { call.reject("https url required"); return; }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Sign-in pages return to com.surgerypractice.app://oauth?... ; pass the URL to the web side. */
    private boolean handleOAuthRedirect(Intent intent) {
        Uri data = intent != null ? intent.getData() : null;
        if (data == null || !OAUTH_SCHEME.equals(data.getScheme()) || !"oauth".equals(data.getHost())) return false;
        JSObject ev = new JSObject();
        ev.put("url", data.toString());
        notifyListeners("oauthRedirect", ev, true);
        intent.setData(null);
        return true;
    }

    /**
     * HTTP request from native code: used for cloud uploads (S3, NAS/WebDAV,
     * token endpoints) where a browser request would be blocked by the
     * server's cross-origin rules. Body is sent as base64 bytes or text.
     */
    @PluginMethod
    public void http(PluginCall call) {
        String url = call.getString("url");
        String method = call.getString("method", "GET");
        JSObject headers = call.getObject("headers", new JSObject());
        String bodyBase64 = call.getString("bodyBase64");
        String bodyText = call.getString("bodyText");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) { call.reject("url required"); return; }
        new Thread(() -> {
            java.net.HttpURLConnection conn = null;
            try {
                conn = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                setMethod(conn, method);
                java.util.Iterator<String> keys = headers.keys();
                while (keys.hasNext()) { String k = keys.next(); conn.setRequestProperty(k, headers.getString(k)); }
                byte[] body = bodyBase64 != null ? Base64.decode(bodyBase64, Base64.DEFAULT) : bodyText != null ? bodyText.getBytes("UTF-8") : null;
                if (body != null) {
                    conn.setDoOutput(true);
                    conn.setFixedLengthStreamingMode(body.length);
                    try (OutputStream os = conn.getOutputStream()) { os.write(body); }
                }
                int status = conn.getResponseCode();
                InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String text = "";
                if (in != null) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    in.close();
                    text = out.toString("UTF-8");
                }
                JSObject ret = new JSObject();
                ret.put("status", status);
                ret.put("body", text.length() > 200000 ? text.substring(0, 200000) : text);
                String etag = conn.getHeaderField("ETag");
                if (etag != null) ret.put("etag", etag);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Network error: " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    /** HttpURLConnection rejects WebDAV verbs like MKCOL/PROPFIND; set them via reflection fallback. */
    private static void setMethod(java.net.HttpURLConnection conn, String method) throws Exception {
        try {
            conn.setRequestMethod(method);
        } catch (java.net.ProtocolException e) {
            java.lang.reflect.Field f = java.net.HttpURLConnection.class.getDeclaredField("method");
            f.setAccessible(true);
            f.set(conn, method);
        }
    }

    // ---------- App lock (fingerprint / face / phone PIN) ----------

    private static final int AUTHENTICATORS =
        BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    /** {available: true} when the phone has a fingerprint, face or screen lock the app can use. */
    @PluginMethod
    public void canAuthenticate(PluginCall call) {
        int status = BiometricManager.from(getContext()).canAuthenticate(AUTHENTICATORS);
        JSObject ret = new JSObject();
        ret.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        ret.put("reason", status == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ? "no-lock-set" : status == BiometricManager.BIOMETRIC_SUCCESS ? "" : "unsupported");
        call.resolve(ret);
    }

    /** Shows Android's own unlock sheet; resolves {success}. */
    @PluginMethod
    public void authenticate(PluginCall call) {
        String reason = call.getString("reason", "Unlock Surgery Practice");
        getActivity().runOnUiThread(() -> {
            try {
                BiometricPrompt prompt = new BiometricPrompt(
                    (FragmentActivity) getActivity(),
                    ContextCompat.getMainExecutor(getContext()),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                            JSObject ret = new JSObject();
                            ret.put("success", true);
                            call.resolve(ret);
                        }

                        @Override
                        public void onAuthenticationError(int code, CharSequence msg) {
                            JSObject ret = new JSObject();
                            ret.put("success", false);
                            ret.put("message", msg.toString());
                            call.resolve(ret);
                        }
                    });
                prompt.authenticate(new BiometricPrompt.PromptInfo.Builder()
                    .setTitle("Surgery Practice")
                    .setSubtitle(reason)
                    .setAllowedAuthenticators(AUTHENTICATORS)
                    .build());
            } catch (Exception e) {
                call.reject("Unlock unavailable: " + e.getMessage());
            }
        });
    }

    /**
     * Shares a file the web app made (PDF bill, prescription, operative
     * note…) through Android's share sheet. whatsapp=true opens WhatsApp
     * directly (straight to the chat when phone is given), falling back to
     * the normal share sheet when WhatsApp isn't installed.
     */
    @PluginMethod
    public void shareFile(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("name", "document.pdf").replaceAll("[\\\\/:*?\"<>|]", "_");
        String mime = call.getString("mimeType", "application/pdf");
        String text = call.getString("text", "");
        String phone = call.getString("phone", "");
        boolean whatsapp = Boolean.TRUE.equals(call.getBoolean("whatsapp", false));
        if (data == null) { call.reject("No file"); return; }
        try {
            File dir = new File(getContext().getCacheDir(), "shared");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("cache unavailable");
            File out = new File(dir, name);
            try (OutputStream os = new FileOutputStream(out)) { os.write(Base64.decode(data, Base64.DEFAULT)); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (!text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (whatsapp) {
                Intent wa = new Intent(send);
                wa.setPackage("com.whatsapp");
                String digits = phone.replaceAll("[^0-9]", "");
                if (digits.length() == 10) digits = "91" + digits;
                if (!digits.isEmpty()) wa.putExtra("jid", digits + "@s.whatsapp.net");
                if (wa.resolveActivity(getContext().getPackageManager()) != null) {
                    getActivity().startActivity(wa);
                    call.resolve();
                    return;
                }
            }
            getActivity().startActivity(Intent.createChooser(send, "Share"));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not share: " + e.getMessage());
        }
    }

    // ---------- helpers ----------

    private InputStream open(String uriStr) throws Exception {
        Uri u = Uri.parse(uriStr);
        if ("file".equals(u.getScheme())) {
            File f = new File(u.getPath());
            // Only files this app put in its own cache may be read by path.
            if (!f.getCanonicalPath().startsWith(getContext().getCacheDir().getCanonicalPath())) throw new SecurityException("Not allowed");
            return new java.io.FileInputStream(f);
        }
        ContentResolver r = getContext().getContentResolver();
        InputStream in = r.openInputStream(u);
        if (in == null) throw new Exception("not found");
        return in;
    }

    private String mimeOf(String uriStr) {
        Uri u = Uri.parse(uriStr);
        String t = "content".equals(u.getScheme()) ? getContext().getContentResolver().getType(u) : null;
        if (t == null) {
            String ext = MimeTypeMap.getFileExtensionFromUrl(uriStr);
            t = ext != null ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase()) : null;
        }
        return t != null ? t : "image/jpeg";
    }

    private static JSObject box(Rect r, float w, float h, String text) {
        JSObject o = new JSObject();
        o.put("x", Math.max(0, r.left / w));
        o.put("y", Math.max(0, r.top / h));
        o.put("w", Math.min(1, r.width() / w));
        o.put("h", Math.min(1, r.height() / h));
        if (text != null) o.put("text", text);
        return o;
    }
}
