plugins { id("com.android.application") version "9.1.1" }

val server = providers.gradleProperty("piikServer").getOrElse("https://grupo.srv1113578.stayx.cloud")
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
        versionCode = 2
        versionName = "0.2.0"
        buildConfigField("String", "PIIK_SERVER", "\"${server.trimEnd('/')}\"")
        manifestPlaceholders["piikCleartext"] = server.startsWith("http://").toString()
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
    }
    buildFeatures { buildConfig = true }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.12.4")
    implementation("io.livekit:livekit-android:2.31.0")
}
