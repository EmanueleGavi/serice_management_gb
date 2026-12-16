import java.net.URLEncoder
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Configuration is read from android/local.properties (not committed), then Gradle properties, then env vars.
val localProps = Properties().apply {
    rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

fun config(key: String, default: String): String =
    localProps.getProperty(key)
        ?: providers.gradleProperty(key).orNull
        ?: System.getenv(key.uppercase().replace('.', '_'))
        ?: default

val msalClientId = config("msal.clientId", "00000000-0000-0000-0000-000000000000")
val msalTenantId = config("msal.tenantId", "organizations")
val msalSignatureHash = config("msal.signatureHash", "REPLACE_WITH_SIGNATURE_HASH")
val apiBaseUrl = config("api.baseUrl", "https://attivita-api.example.com")
val apiScope = config("api.scope", "api://00000000-0000-0000-0000-000000000000/access_as_user")

android {
    namespace = "it.gb.attivita"
    compileSdk = 35

    defaultConfig {
        applicationId = "it.gb.attivita"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        buildConfigField("String", "API_SCOPE", "\"$apiScope\"")
        manifestPlaceholders["msalSignatureHash"] = msalSignatureHash
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

/** Generates res/raw/auth_config_single_account.json for MSAL from the build configuration. */
abstract class GenerateMsalConfigTask : DefaultTask() {
    @get:Input abstract val clientId: Property<String>
    @get:Input abstract val tenantId: Property<String>
    @get:Input abstract val signatureHash: Property<String>
    @get:OutputDirectory abstract val outputDirectory: DirectoryProperty

    @TaskAction
    fun generate() {
        val redirect = "msauth://it.gb.attivita/" + URLEncoder.encode(signatureHash.get(), "UTF-8")
        val json = """
            {
              "client_id": "${clientId.get()}",
              "authorization_user_agent": "DEFAULT",
              "redirect_uri": "$redirect",
              "account_mode": "SINGLE",
              "broker_redirect_uri_registered": true,
              "authorities": [
                {
                  "type": "AAD",
                  "audience": { "type": "AzureADMyOrg", "tenant_id": "${tenantId.get()}" }
                }
              ]
            }
        """.trimIndent()
        val raw = outputDirectory.get().dir("raw").asFile.apply { mkdirs() }
        raw.resolve("auth_config_single_account.json").writeText(json)
    }
}

val generateMsalConfig = tasks.register<GenerateMsalConfigTask>("generateMsalConfig") {
    clientId.set(msalClientId)
    tenantId.set(msalTenantId)
    signatureHash.set(msalSignatureHash)
    outputDirectory.set(layout.buildDirectory.dir("generated/msal/res"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.res?.addGeneratedSourceDirectory(generateMsalConfig, GenerateMsalConfigTask::outputDirectory)
    }
}

dependencies {
    implementation(project(":core"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.msal) {
        exclude(group = "io.opentelemetry")
    }

    debugImplementation(libs.androidx.compose.ui.tooling)
}
