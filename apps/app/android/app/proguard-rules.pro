# MiniMed / Signum Android R8 / ProGuard keep rules.
# Preserve line numbers for crash de-obfuscation (upload mapping.txt to store console).
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod

# Capacitor core, runtime annotations, and all official/third-party/custom plugins invoked via reflection.
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep class ee.forgr.** { *; }
-keep @interface com.getcapacitor.annotation.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keep class dev.localmed.search.MainActivity { *; }
-keep class dev.localmed.search.MainActivity$* { *; }
-keep class dev.localmed.search.LocalMed* { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Android WorkManager workers, Services, BroadcastReceivers, and AppWidgetProviders.
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class dev.localmed.search.HealthTelemetrySyncWorker { *; }
-keep class dev.localmed.search.ApkUpdate* { *; }
-keep class dev.localmed.search.LocalMedWidgetProvider { *; }

# Android Health Connect SDK records & client classes.
-keep class androidx.health.connect.client.** { *; }

# Native JNI bridges (SQLCipher, Sherpa-ONNX, Arm llama.cpp AI chat).
-keep class net.zetetic.** { *; }
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keep class com.arm.aichat.** { *; }
-keep class dev.localmed.search.Native* { *; }

# Keep native methods everywhere so JNI bindings cannot be stripped or renamed.
-keepclasseswithmembernames class * {
    native <methods>;
}
