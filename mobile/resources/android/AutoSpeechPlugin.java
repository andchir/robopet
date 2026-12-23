package com.robopet.app;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;

/** Keep one Android service binding across utterances, including silence timeouts. */
@CapacitorPlugin(name = "AutoSpeech")
public class AutoSpeechPlugin extends Plugin {
    private SpeechRecognizer recognizer;
    private PluginCall active;
    private boolean awaitingFinal;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = this::close;

    @PluginMethod
    public void start(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (active != null) {
                call.reject("RecognitionService busy", "CAPTURE_BUSY");
                return;
            }
            active = call;
            awaitingFinal = false;
            try {
                if (recognizer == null) {
                    recognizer = SpeechRecognizer.createSpeechRecognizer(getActivity());
                }
                recognizer.setRecognitionListener(new Listener(call));
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("language", "en-US"))
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                recognizer.startListening(intent);
            } catch (RuntimeException error) {
                active = null;
                close();
                call.reject("Cannot start Android speech recognition", error);
            }
        });
    }

    private class Listener implements RecognitionListener {
        private final PluginCall call;
        Listener(PluginCall call) { this.call = call; }

        @Override public void onResults(Bundle results) {
            if (active != call) return;
            handler.removeCallbacks(timeout);
            active = null;
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            call.resolve(new JSObject().put("matches", matches == null ? new JSArray() : new JSArray(matches)));
        }

        @Override public void onError(int error) {
            if (active != call) return;
            handler.removeCallbacks(timeout);
            active = null;
            switch (error) {
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                case SpeechRecognizer.ERROR_NO_MATCH:
                    call.resolve(new JSObject());
                    break;
                case SpeechRecognizer.ERROR_SERVER_DISCONNECTED:
                    close();
                    call.reject("SpeechRecognizer disconnected", "CAPTURE_BUSY");
                    break;
                case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                case SpeechRecognizer.ERROR_AUDIO:
                case SpeechRecognizer.ERROR_CLIENT:
                    close();
                    call.reject("SpeechRecognizer busy (" + error + ")", "CAPTURE_BUSY");
                    break;
                case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                    close();
                    call.reject("Speech language unavailable", "LANGUAGE_UNAVAILABLE");
                    break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                    close();
                    call.reject("Network error", "NETWORK");
                    break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                    call.reject("Microphone permission denied");
                    break;
                default:
                    call.reject("Android SpeechRecognizer error " + error);
            }
        }

        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {
            if (active == call) notifyListeners("speech", event());
        }

        private JSObject event() {
            return new JSObject().put("session", call.getInt("session"));
        }

        @Override public void onRmsChanged(float rms) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {
            if (active == call) awaitFinal();
        }
        @Override public void onPartialResults(Bundle partial) {
            if (active != call || partial == null) return;
            ArrayList<String> matches = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (matches != null && !matches.isEmpty()) {
                notifyListeners("speech", event().put("text", matches.get(0)));
            }
        }
        @Override public void onEvent(int type, Bundle params) {}
    }

    // A microphone release requests the final result. Only cancellation
    // destroys the recognizer immediately.
    @PluginMethod
    public void finish(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!awaitingFinal && active != null && call.getInt("session", -1).equals(active.getInt("session"))) {
                try {
                    awaitFinal();
                    recognizer.stopListening();
                } catch (RuntimeException error) {
                    close();
                }
            }
            call.resolve();
        });
    }

    private void awaitFinal() {
        awaitingFinal = true;
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, 5000);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            close();
            call.resolve();
        });
    }

    private void close() {
        handler.removeCallbacks(timeout);
        PluginCall pending = active;
        active = null;
        if (recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
        if (pending != null) pending.resolve(new JSObject());
    }

    @Override protected void handleOnDestroy() { close(); }
}
