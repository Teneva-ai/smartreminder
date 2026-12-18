// Included by the pinned ml_coord.c in the isolated one-node probe only.
// Replace HTTP upgrade with the existing Teneva binary WebSocket carrier.
// Noise, map processing, ACLs, discovery and WireGuard stay in MicroLink.
#include "esp_crt_bundle.h"
#include "esp_transport.h"
#include "esp_transport_ssl.h"
#include "esp_transport_ws.h"
extern char sr_device_token[65];
static esp_transport_handle_t sr_tls, sr_ws;

static void coord_close_conn(microlink_t *ml) {
    ml->coord_sock = -1;
    if (sr_ws) esp_transport_destroy(sr_ws);
    if (sr_tls) esp_transport_destroy(sr_tls);
    sr_ws = sr_tls = NULL;
}

static int sr_open(microlink_t *ml, const char *noise) {
    char headers[480];
    coord_close_conn(ml);
    sr_tls = esp_transport_ssl_init();
    if (!sr_tls) return -1;
    esp_transport_ssl_crt_bundle_attach(sr_tls, esp_crt_bundle_attach);
    sr_ws = esp_transport_ws_init(sr_tls);
    if (!sr_ws) goto fail;
    esp_transport_ws_set_path(sr_ws, "/v1/control");
    int n = snprintf(headers, sizeof(headers),
        "Authorization: Bearer %s\r\nX-Tailscale-Handshake: %s\r\n", sr_device_token, noise);
    if (n <= 0 || n >= sizeof(headers) ||
        esp_transport_ws_set_headers(sr_ws, headers) != ESP_OK) goto fail;
    memset(headers, 0, sizeof(headers));
    if (esp_transport_connect(sr_ws, "hub.teneva.ai", 443, 15000) != 0) goto fail;
    ml->coord_sock = esp_transport_get_socket(sr_tls);
    if (ml->coord_sock < 0) goto fail;
    puts("SR WSS");
    return 0;
fail:
    puts("SR CONTROL_ERROR");
    coord_close_conn(ml);
    return -1;
}

static void coord_set_rcv_timeout(microlink_t *ml, uint32_t ms) {
    ml->coord_st.rcv_timeout_ms = ms ? ms : 1;
}

static int coord_raw_recv(microlink_t *ml, uint8_t *buf, size_t len) {
    uint64_t start = ml_get_time_ms();
    do {
        int n = esp_transport_read(sr_ws, (char *)buf, len, COORD_RECV_SLICE_MS);
        if (n < 0) { errno = EIO; return -1; }
        if (n > 0) {
            int op = esp_transport_ws_get_read_opcode(sr_ws);
            if (op != WS_TRANSPORT_OPCODES_BINARY && op != WS_TRANSPORT_OPCODES_CONT) {
                errno = EPROTO;
                return -1;
            }
            return n;
        }
        if (ml_shutdown_requested(ml)) { errno = ECANCELED; return -1; }
    } while (ml_get_time_ms() - start < ml->coord_st.rcv_timeout_ms);
    errno = EAGAIN;
    return -1;
}

static int coord_send(microlink_t *ml, const uint8_t *data, size_t len) {
    // IDF temporarily masks its write buffer in place.
    char *copy = ml_psram_malloc(len);
    if (!copy) return -1;
    memcpy(copy, data, len);
    int n = esp_transport_write(sr_ws, copy, len, 5000);
    free(copy);
    return n == (int)len ? 0 : -1;
}
