#include <jni.h>

extern void minimed_spelling_init(void);
extern double minimed_spelling_setup(const char *);
extern const char *minimed_spelling_correct(const char *);

// The Java boundary accepts only ASCII and BMP Cyrillic (no NUL or surrogates), where
// JNI modified UTF-8 and ScriptC's UTF-8 cstring have identical encodings.
JNIEXPORT void JNICALL
Java_dev_localmed_search_LocalMedSpellingPlugin_nativeInitialize(JNIEnv *env, jclass cls) {
    minimed_spelling_init();
}

JNIEXPORT jint JNICALL
Java_dev_localmed_search_LocalMedSpellingPlugin_nativeSetup(
    JNIEnv *env, jclass cls, jstring value) {
    const char *input = (*env)->GetStringUTFChars(env, value, 0);
    if (!input) return -1;
    double count = minimed_spelling_setup(input);
    (*env)->ReleaseStringUTFChars(env, value, input);
    return (jint) count;
}

JNIEXPORT jstring JNICALL
Java_dev_localmed_search_LocalMedSpellingPlugin_nativeCorrect(
    JNIEnv *env, jclass cls, jstring value) {
    const char *input = (*env)->GetStringUTFChars(env, value, 0);
    if (!input) return 0;
    const char *result = minimed_spelling_correct(input);
    jstring output = result ? (*env)->NewStringUTF(env, result) : 0;
    (*env)->ReleaseStringUTFChars(env, value, input);
    return output;
}
