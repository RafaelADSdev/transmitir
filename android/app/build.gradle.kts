plugins { id("com.android.application") version "9.1.1" }

val serverOverride = providers.gradleProperty("piikServer")
// Saved Android sessions are bound to the API origin.
val server = serverOverride.getOrElse("https://grupo.srv1113578.stayx.cloud")
val website = serverOverride.getOrElse("https://sofaon.vercuno.com.br")
require(server.matches(Regex("https://[A-Za-z0-9.:-]+/?|http://10\\.0\\.2\\.2:[0-9]+/?"))) {
    "Use HTTPS ou o endereço local do emulador."
}

android {
    namespace = "tv.piik.grupo"
    compileSdk = 36
    defaultConfig {
        applicationId = "tv.piik.grupo"
        minSdk = 29
        targetSdk = 36
        versionCode = 11
        versionName = "0.7.1"
        buildConfigField("String", "PIIK_SERVER", "\"${server.trimEnd('/')}\"")
        buildConfigField("String", "PIIK_WEBSITE", "\"${website.trimEnd('/')}\"")
        manifestPlaceholders["piikCleartext"] = server.startsWith("http://").toString()
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
    }
    buildFeatures { buildConfig = true }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.12.4")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    // Use the same Fragment version at compile time and runtime for Activity Result permissions.
    implementation("androidx.fragment:fragment:1.5.7")
    implementation("com.google.android.gms:play-services-base:18.5.0")
    // Google ID 1.2.1 requires newer Kotlin metadata than the current Android Gradle Plugin supports.
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.0")
    implementation("io.livekit:livekit-android:2.31.0")
}
