package dev.localmed.search;

import android.os.Build;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/** A single process-local ScriptC runtime, confined to its own thread across WebViews. */
@CapacitorPlugin(name = "LocalMedSpelling")
public final class LocalMedSpellingPlugin extends Plugin {
    private static final String TAG = "LocalMedSpelling";
    private static final int MAX_WORDS = 16;
    private static final int MAX_VOCABULARY_CHARS = 8 * 1024 * 1024;
    private static final Pattern WORD = Pattern.compile("[a-zа-я]{4,64}");
    private static final Pattern ID = Pattern.compile("[0-9a-f-]{36}");
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor(
        task -> new Thread(task, "MiniMedSpelling")
    );

    // Access these only from WORKER. An absent library or unsupported API is normal.
    private static boolean triedLoading;
    private static boolean loaded;
    private static String installedId;

    private static native void nativeInitialize();
    private static native int nativeSetup(String vocabulary);
    private static native String nativeCorrect(String word);

    @PluginMethod
    public void correctWords(PluginCall call) {
        String id = call.getString("id");
        JSArray words = call.getArray("words");
        String vocabulary = call.getString("vocabulary");
        Integer count = call.getInt("count");
        if (id == null || !ID.matcher(id).matches() || words == null
            || words.length() > MAX_WORDS) {
            resolve(call, "invalid");
            return;
        }
        String[] input = new String[words.length()];
        for (int i = 0; i < input.length; i++) {
            Object value = words.opt(i);
            if (!(value instanceof String word) || !WORD.matcher(word).matches()) {
                resolve(call, "invalid");
                return;
            }
            input[i] = word;
        }
        WORKER.execute(() -> correct(call, id, input, vocabulary, count));
    }

    private static void correct(
        PluginCall call, String id, String[] words, String vocabulary, Integer count
    ) {
        if (!loadRuntime()) {
            resolve(call, "unavailable");
            return;
        }
        try {
            if (!id.equals(installedId)) {
                if (vocabulary == null) {
                    resolve(call, "needs-vocabulary");
                    return;
                }
                if (count == null || !validVocabulary(vocabulary, count)) {
                    resolve(call, "invalid");
                    return;
                }
                installedId = null;
                if (nativeSetup(vocabulary) != count) {
                    resolve(call, "invalid");
                    return;
                }
                installedId = id;
            }
            // Empty batches only check or warm the resident vocabulary; no typo walk is run.
            JSArray results = new JSArray();
            for (String word : words) {
                String json = nativeCorrect(word);
                if (json == null) {
                    resolve(call, "invalid");
                    return;
                }
                results.put("null".equals(json) ? JSONObject.NULL : new JSONObject(json));
            }
            call.resolve(new JSObject().put("status", "ok").put("results", results));
        } catch (LinkageError | JSONException exception) {
            loaded = false;
            installedId = null;
            // Do not log queries, vocabulary, JSON or exception messages.
            Log.w(TAG, "Spelling accelerator disabled after a bridge failure.");
            resolve(call, "unavailable");
        }
    }

    private static boolean loadRuntime() {
        if (Build.VERSION.SDK_INT < 26) return false;
        if (!triedLoading) {
            triedLoading = true;
            try {
                System.loadLibrary("minimed-spelling");
                nativeInitialize();
                loaded = true;
            } catch (LinkageError exception) {
                Log.i(TAG, "ScriptC spelling library not available.");
            }
        }
        return loaded;
    }

    private static boolean validVocabulary(String value, int count) {
        if (count <= 0 || value.length() > MAX_VOCABULARY_CHARS) return false;
        int lines = 0;
        int start = 0;
        int tab = -1;
        String previous = "";
        long weight = -1;
        long nextWeight = 0;
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '\t' && tab < 0) {
                if ((i == start) != (lines == count)) return false;
                if (lines < count) {
                    String word = value.substring(start, i);
                    if (previous.compareTo(word) >= 0) return false;
                    previous = word;
                }
                tab = i;
            } else if (c == '\n' && tab >= 0 && i > tab + 1 && lines < count) {
                if (nextWeight <= weight || (lines == 0 && nextWeight != 0)) return false;
                weight = nextWeight;
                nextWeight = 0;
                lines++;
                start = i + 1;
                tab = -1;
            } else if (tab >= 0) {
                if (c < '0' || c > '9') return false;
                nextWeight = nextWeight * 10 + (c - '0');
                if (nextWeight > 0xffffffffL) return false;
            } else if (!((c >= 'a' && c <= 'z') || (c >= 'а' && c <= 'я')
                || (c >= '0' && c <= '9'))) {
                return false;
            }
        }
        return lines == count && tab == start && tab < value.length() - 1 && nextWeight > weight;
    }

    private static void resolve(PluginCall call, String status) {
        call.resolve(new JSObject().put("status", status));
    }
}
