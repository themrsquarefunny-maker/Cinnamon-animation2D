# Firma universal de Android

`cinnamon-universal.p12` es el keystore que firma **todas** las compilaciones de Cinnamon-animation2D (debug y release). Al usar siempre la misma clave, Android acepta la nueva APK como actualización de la anterior y no hay que desinstalar la app en cada versión.

| Dato | Valor |
| --- | --- |
| Archivo | `android/keystore/cinnamon-universal.p12` |
| Tipo | PKCS12 |
| Alias | `cinnamon` |
| Contraseña del almacén | `cinnamon2026` |
| Contraseña de la clave | `cinnamon2026` |
| Validez | 100 años |

Las credenciales están en `android/app/build.gradle`. Este repositorio es público: el keystore es solo para distribución comunitaria de la app, no protege secretos. Si en el futuro se publica en Google Play, conviene migrar a un keystore privado + GitHub Secrets.

## Primera actualización

La app instalada antes de Alpha 12 se firmó con un keystore de depuración efímero de GitHub Actions. Android no permite cambiar la firma de una app instalada, así que **la primera vez hay que desinstalar** y volver a instalar la APK universal. A partir de ahí, todas las actualizaciones se instalan encima sin perder proyectos.

## Compilar localmente

```bash
cd android
./gradlew assembleDebug    # APK firmada con la clave universal
./gradlew assembleRelease  # APK release firmada con la misma clave
```

`versionCode` vive en `android/app/build.gradle` y debe subir en cada entrega. La versión 0.6.5 usa `versionCode 3` y `versionName "0.6.5"`.
