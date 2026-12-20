package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.linux.LinuxEnv
import org.junit.Assert.assertEquals
import org.junit.Test

class ClientIdentityTest {
    @Test fun formatsTheAppSurfaceVersionAndLanguage() {
        assertEquals("android-app; v=0.8.2-beta.12; lang=ar", ClientIdentity.format("0.8.2-beta.12", "ar"))
        assertEquals("android-app; v=0.8.1; lang=en", ClientIdentity.format("0.8.1", "en"))
        assertEquals("android-app; v=0.8.1; lang=ar", ClientIdentity.format("0.8.1", "ar-SA"))
    }

    @Test fun anyOtherLanguageIsSentAsEnglish() {
        assertEquals("android-app; v=1; lang=en", ClientIdentity.format("1", "fr"))
        assertEquals("android-app; v=1; lang=en", ClientIdentity.format("1", ""))
    }

    @Test fun aStrangeVersionIsLeftOutNotPassedOn() {
        assertEquals("android-app; lang=ar", ClientIdentity.format("1.0; surface=pc-web", "ar"))
        assertEquals("android-app; lang=en", ClientIdentity.format("", "en"))
        assertEquals("android-app; lang=en", ClientIdentity.format("x".repeat(41), "en"))
    }

    @Test fun theLinuxRuntimeNameMatchesTheServer() {
        assertEquals("android-linux", LinuxEnv.RUNTIME)
    }
}
