// A terminal for the phone's Linux: starts a program on a pseudo-terminal of its own, as a terminal window does on a
// computer. Java can start programs but cannot give them a terminal, so this small file does (used by term/Pty.kt).
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <jni.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>

#ifndef IUTF8
#define IUTF8 0040000
#endif

#define JNI(name) Java_io_github_lahkiri_vara_mobile_term_Pty_##name

static char **strings(JNIEnv *env, jobjectArray a) {
    jsize n = (*env)->GetArrayLength(env, a);
    char **out = calloc((size_t) n + 1, sizeof(char *));
    if (!out) return NULL;
    for (jsize i = 0; i < n; i++) {
        jstring s = (*env)->GetObjectArrayElement(env, a, i);
        const char *c = (*env)->GetStringUTFChars(env, s, NULL);
        out[i] = c ? strdup(c) : NULL;
        if (c) (*env)->ReleaseStringUTFChars(env, s, c);
        (*env)->DeleteLocalRef(env, s);
    }
    return out;
}

static void drop(char **a) {
    if (!a) return;
    for (char **p = a; *p; p++) free(*p);
    free(a);
}

static jint fail(JNIEnv *env, const char *what) {
    char m[200] = "";
    strncat(m, what, 90);
    strncat(m, ": ", 3);
    strncat(m, strerror(errno), 90);
    (*env)->ThrowNew(env, (*env)->FindClass(env, "java/io/IOException"), m);
    return -1;
}

// Returns the terminal's file descriptor; the program's process id goes to pid[0].
JNIEXPORT jint JNICALL JNI(open)(JNIEnv *env, jclass c, jobjectArray command, jobjectArray vars, jint cols, jint rows, jintArray pid) {
    (void) c;
    int m = open("/dev/ptmx", O_RDWR | O_CLOEXEC);
    if (m < 0) return fail(env, "no terminal");
    char name[64];
    if (grantpt(m) || unlockpt(m) || ptsname_r(m, name, sizeof name)) { int e = errno; close(m); errno = e; return fail(env, "no terminal"); }
    struct termios t;
    if (tcgetattr(m, &t) == 0) {
        t.c_iflag |= IUTF8;                             // backspace takes back a whole letter, Arabic too
        t.c_iflag &= ~(tcflag_t) (IXON | IXOFF);        // Ctrl+S must not freeze the screen
        tcsetattr(m, TCSANOW, &t);
    }
    struct winsize w = { .ws_row = (unsigned short) rows, .ws_col = (unsigned short) cols };
    ioctl(m, TIOCSWINSZ, &w);

    // Everything is made ready before the fork: after it only simple system calls are safe.
    char **argv = strings(env, command), **envp = strings(env, vars);
    if (!argv || !envp || !argv[0]) { drop(argv); drop(envp); close(m); errno = ENOMEM; return fail(env, "no terminal"); }
    pid_t child = fork();
    if (child < 0) { int e = errno; drop(argv); drop(envp); close(m); errno = e; return fail(env, "cannot start"); }
    if (child == 0) {
        sigset_t none;
        sigfillset(&none);
        sigprocmask(SIG_UNBLOCK, &none, NULL);
        setsid();
        int s = open(name, O_RDWR);
        if (s < 0) _exit(126);
        ioctl(s, TIOCSCTTY, 0);
        dup2(s, 0); dup2(s, 1); dup2(s, 2);
        for (int fd = 3; fd < 1024; fd++) close(fd);    // none of the app's files reach the program
        execve(argv[0], argv, envp);
        _exit(127);
    }
    drop(argv); drop(envp);
    jint p = child;
    (*env)->SetIntArrayRegion(env, pid, 0, 1, &p);
    return m;
}

JNIEXPORT void JNICALL JNI(size)(JNIEnv *env, jclass c, jint fd, jint cols, jint rows) {
    (void) env; (void) c;
    struct winsize w = { .ws_row = (unsigned short) rows, .ws_col = (unsigned short) cols };
    ioctl(fd, TIOCSWINSZ, &w);
}

JNIEXPORT jint JNICALL JNI(read)(JNIEnv *env, jclass c, jint fd, jbyteArray into) {
    (void) c;
    char b[16384];
    jsize max = (*env)->GetArrayLength(env, into);
    ssize_t n;
    do n = read(fd, b, max < (jsize) sizeof b ? (size_t) max : sizeof b); while (n < 0 && errno == EINTR);
    if (n <= 0) return -1;                              // the program ended: Linux answers EIO here
    (*env)->SetByteArrayRegion(env, into, 0, (jsize) n, (const jbyte *) b);
    return (jint) n;
}

// Writes everything; false when the program is gone.
JNIEXPORT jboolean JNICALL JNI(write)(JNIEnv *env, jclass c, jint fd, jbyteArray data) {
    (void) c;
    jsize n = (*env)->GetArrayLength(env, data), at = 0;
    jbyte *b = (*env)->GetByteArrayElements(env, data, NULL);
    if (!b) return JNI_FALSE;
    while (at < n) {
        ssize_t k = write(fd, b + at, (size_t) (n - at));
        if (k < 0 && errno == EINTR) continue;
        if (k <= 0) break;
        at += (jsize) k;
    }
    (*env)->ReleaseByteArrayElements(env, data, b, JNI_ABORT);
    return at == n ? JNI_TRUE : JNI_FALSE;
}

// Waits for the program and returns how it ended: its exit code, or minus the signal that stopped it.
JNIEXPORT jint JNICALL JNI(wait)(JNIEnv *env, jclass c, jint pid) {
    (void) env; (void) c;
    int st;
    pid_t r;
    do r = waitpid(pid, &st, 0); while (r < 0 && errno == EINTR);
    if (r < 0) return -1;
    return WIFEXITED(st) ? WEXITSTATUS(st) : WIFSIGNALED(st) ? -WTERMSIG(st) : 0;
}

// The window was closed: the program and what it started are told so, as on a computer.
JNIEXPORT void JNICALL JNI(hangup)(JNIEnv *env, jclass c, jint pid) {
    (void) env; (void) c;
    if (pid > 1) { kill(-pid, SIGHUP); kill(pid, SIGHUP); }
}

JNIEXPORT void JNICALL JNI(close)(JNIEnv *env, jclass c, jint fd) {
    (void) env; (void) c;
    close(fd);
}
