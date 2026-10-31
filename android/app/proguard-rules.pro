# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class it.gb.attivita.core.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class it.gb.attivita.core.**$$serializer { *; }

# MSAL
-keep class com.microsoft.identity.** { *; }
-dontwarn com.microsoft.identity.**
-dontwarn io.opentelemetry.**
-dontwarn com.google.crypto.tink.**
-dontwarn edu.umd.cs.findbugs.annotations.**
