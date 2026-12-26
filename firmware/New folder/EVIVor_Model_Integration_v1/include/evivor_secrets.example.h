#ifndef EVIVOR_SECRETS_H
#define EVIVOR_SECRETS_H

/*
 * Template for include/evivor_secrets.h (which is git-ignored).
 *
 * Copy this file to include/evivor_secrets.h and fill in your own 2.4 GHz
 * Wi-Fi credentials. Keep the values as string literals.
 *
 * Leave both values empty to run the firmware without Wi-Fi: the sensor and
 * inference pipeline still runs normally and the serial log reports
 * WIFI_NOT_CONFIGURED.
 *
 * Never commit real credentials and never print them to the serial log.
 */

#define EVIVOR_WIFI_SSID     ""
#define EVIVOR_WIFI_PASSWORD ""

/*
 * Optional local-LAN judge-demo backend upload. Leave host/key empty to keep
 * the firmware offline-only. With both set, the Pico posts genuine vitals to
 * POST /api/v1/device/heartbeat and FALL-candidate events (type=FALL) to
 * POST /api/v1/device/events using "Authorization: Device <key>".
 *
 * Plain HTTP only: use this on a trusted demo Wi-Fi, never over the internet.
 * EVIVOR_BACKEND_HOST must be the backend laptop's dotted IPv4 LAN address.
 * Get the device key from `flask create-device`; never commit or print it.
 */
#define EVIVOR_BACKEND_HOST   ""
#define EVIVOR_BACKEND_PORT   5000
#define EVIVOR_DEVICE_API_KEY ""
#define EVIVOR_FIRMWARE_VERSION "evivor-demo-1.0"

#endif /* EVIVOR_SECRETS_H */
