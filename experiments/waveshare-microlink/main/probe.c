// This diagnostic never runs the production service or accepts cards.
#include <stdio.h>
#include <string.h>
#include <sys/time.h>
#include <unistd.h>
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_eth.h"
#include "esp_wifi.h"
#include "esp_log.h"
#include "nvs_flash.h"
#include "cJSON.h"
#include "microlink.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"

char sr_device_token[65];
static char grant[256], name[64], peer[20], challenge[33];
static uint8_t noise[32];
static EventGroupHandle_t online;

static void got_ip(void *ctx, esp_event_base_t base, int32_t id, void *event) {
    xEventGroupSetBits(online, 1);
}

#ifndef CONFIG_ETH_USE_OPENETH
// Log only the numeric reason. Never report network names or credentials.
static void wifi_event(void *ctx, esp_event_base_t base, int32_t id, void *event) {
    static unsigned retries;
    if (id == WIFI_EVENT_STA_CONNECTED) {
        puts("SR ASSOCIATED");
    } else if (id == WIFI_EVENT_STA_DISCONNECTED) {
        const wifi_event_sta_disconnected_t *info = event;
        printf("SR WIFI_REASON %u\n", (unsigned)info->reason);
        if (info->reason == WIFI_REASON_AUTH_FAIL || info->reason == WIFI_REASON_802_1X_AUTH_FAILED ||
            retries >= 3 || (xEventGroupGetBits(online) & 1)) {
            puts("SR WIFI_ERROR");
            return;
        }
        ++retries;
        if (esp_wifi_connect() != ESP_OK) puts("SR RETRY_ERROR");
    }
}
#endif

static void network(void) {
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    online = xEventGroupCreate();
#ifdef CONFIG_ETH_USE_OPENETH
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_ETH_GOT_IP, got_ip, NULL));
    eth_mac_config_t mac = ETH_MAC_DEFAULT_CONFIG();
    eth_phy_config_t phy = ETH_PHY_DEFAULT_CONFIG();
    phy.autonego_timeout_ms = 100;
    esp_eth_config_t cfg = ETH_DEFAULT_CONFIG(esp_eth_mac_new_openeth(&mac), esp_eth_phy_new_dp83848(&phy));
    esp_eth_handle_t eth;
    ESP_ERROR_CHECK(esp_eth_driver_install(&cfg, &eth));
    esp_netif_config_t net = ESP_NETIF_DEFAULT_ETH();
    ESP_ERROR_CHECK(esp_netif_attach(esp_netif_new(&net), esp_eth_new_netif_glue(eth)));
    ESP_ERROR_CHECK(esp_eth_start(eth));
#else
    // Only read the existing personal network from the board, never export it.
    nvs_handle_t ar;
    char profile[1024];
    size_t len = sizeof(profile);
    if (nvs_open("ar", NVS_READONLY, &ar) != ESP_OK) {
        puts("SR STORAGE_ERROR");
        return;
    }
    esp_err_t err = nvs_get_str(ar, "wifi-config", profile, &len);
    wifi_config_t cfg = {0};
    if (err == ESP_ERR_NVS_NOT_FOUND) {
        char ssid[33] = {0}, pass[65] = {0};
        size_t slen = sizeof(ssid), plen = sizeof(pass);
        if (nvs_get_str(ar, "ssid", ssid, &slen) == ESP_OK &&
            nvs_get_str(ar, "pass", pass, &plen) == ESP_OK) {
            memcpy(cfg.sta.ssid, ssid, slen - 1);
            memcpy(cfg.sta.password, pass, plen - 1);
        }
        memset(pass, 0, sizeof(pass));
    } else if (err == ESP_OK) {
        cJSON *json = cJSON_Parse(profile);
        memset(profile, 0, sizeof(profile));
        const char *ssid = cJSON_GetStringValue(cJSON_GetObjectItem(json, "ssid"));
        const char *pass = cJSON_GetStringValue(cJSON_GetObjectItem(json, "pass"));
        const char *auth = cJSON_GetStringValue(cJSON_GetObjectItem(json, "auth"));
        if (ssid && pass && strlen(ssid) <= 32 && strlen(pass) <= 64 &&
            (!auth || strcmp(auth, "wpa2-enterprise") != 0)) {
            memcpy(cfg.sta.ssid, ssid, strlen(ssid));
            memcpy(cfg.sta.password, pass, strlen(pass));
        }
        cJSON_Delete(json);
    }
    nvs_close(ar);
    if (!cfg.sta.ssid[0]) {
        puts("SR PROFILE_ERROR");
        return;
    }
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, got_ip, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, wifi_event, NULL));
    cfg.sta.scan_method = WIFI_ALL_CHANNEL_SCAN;
    cfg.sta.sort_method = WIFI_CONNECT_AP_BY_SIGNAL;
    cfg.sta.sae_pwe_h2e = WPA3_SAE_PWE_BOTH;
    cfg.sta.pmf_cfg.capable = true;
    if (cfg.sta.password[0]) cfg.sta.threshold.authmode = WIFI_AUTH_WPA2_PSK;
    esp_netif_create_default_wifi_sta();
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    init.nvs_enable = false;
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &cfg));
    memset(&cfg,0,sizeof(cfg));
    ESP_ERROR_CHECK(esp_wifi_start());
    puts("SR WIFI_CONNECTING");
    ESP_ERROR_CHECK(esp_wifi_connect());
#endif
}

static bool field(cJSON *j, const char *key, char *out, size_t cap) {
    const char *s = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(j, key));
    if (!s || !*s || strlen(s) >= cap) return false;
    strcpy(out, s);
    return true;
}

static bool configure(const char *line) {
    cJSON *j = cJSON_Parse(line);
    char pub[65];
    const char *hex = "0123456789abcdef";
    bool ok = field(j,"token",sr_device_token,sizeof(sr_device_token)) &&
        strlen(sr_device_token)==64 && strspn(sr_device_token,hex)==64 &&
        field(j,"key",pub,sizeof(pub)) && strlen(pub)==64 && strspn(pub,hex)==64 &&
        field(j,"grant",grant,sizeof(grant)) && field(j,"name",name,sizeof(name)) &&
        field(j,"peer",peer,sizeof(peer)) && (microlink_parse_ip(peer) >> 22)==0x191 &&
        field(j,"nonce",challenge,sizeof(challenge)) && strlen(challenge)==32 && strspn(challenge,hex)==32;
    double utc = cJSON_GetNumberValue(cJSON_GetObjectItem(j,"time"));
    if (!(utc >= 1735689600 && utc < 4102444800)) ok = false;
    struct timeval tv = {.tv_sec=ok ? (time_t)utc : 0};
    cJSON_Delete(j);
    if (!ok || settimeofday(&tv,NULL)) return false;
    for(int i=0;i<32;i++) sscanf(pub+2*i, "%2hhx", noise+i);
    return true;
}

static bool roundtrip(microlink_t *ml) {
    microlink_tcp_socket_t *s = microlink_tcp_connect(ml,microlink_parse_ip(peer),47323,6500);
    if (!s) return false;
    char req[240], reply[512] = {0};
    int n=snprintf(req,sizeof(req),"POST /v1/peer HTTP/1.1\r\nHost: %s\r\nConnection: close\r\nContent-Length: 32\r\n\r\n%s",peer,challenge);
    int used = 0;
    if (microlink_tcp_send(s,req,n)==ESP_OK) {
        while(used<sizeof(reply)-1) {
            int r=microlink_tcp_recv(s,reply+used,sizeof(reply)-1-used,4500);
            if(r<=0) break;
            used+=r;
            if(strstr(reply,challenge))break;
        }
    }
    microlink_tcp_close(s);
    char *body=strstr(reply,"\r\n\r\n");
    return body && !strncmp(reply,"HTTP/1.1 200 ",13) && !strcmp(body+4,challenge);
}

void app_main(void) {
    setvbuf(stdout,NULL,_IONBF,0);
    esp_log_level_set("*",ESP_LOG_NONE);
    puts("SR START");
    if(nvs_flash_init()!=ESP_OK){puts("SR NVS_ERROR");return;}
    network();
    if(!(xEventGroupWaitBits(online,1,pdFALSE,pdTRUE,pdMS_TO_TICKS(45000)) & 1)) {
        puts("SR NO_NETWORK"); return;
    }
    int64_t next_ready = 0;
    char line[960];
    int pos=0;
    for (;;) {
        if (!pos && esp_timer_get_time() >= next_ready) {
            puts("SR READY");
            next_ready = esp_timer_get_time() + 5000000;
        }
        char c;
        if(read(0,&c,1)!=1){vTaskDelay(pdMS_TO_TICKS(5));continue;}
        if(c=='\r'||c=='\n') {
            line[pos]='\0';
            if(pos && configure(line))break;
            if(pos)puts("SR INPUT_ERROR");
            pos=0;
        } else if(pos<sizeof(line)-1) line[pos++]=c;
    }
    memset(line,0,sizeof(line));
    puts("SR CONFIGURED");
    microlink_config_t cfg = {.auth_key=grant,.device_name=name,.max_peers=8,
        .ctrl_host="hub.teneva.ai",.ctrl_noise_pubkey=noise,.streaming_map_fetch=true};
    microlink_t *ml=microlink_init(&cfg);
    if(!ml || microlink_start(ml)!=ESP_OK){puts("SR INIT_ERROR");return;}
    bool joined=false;
    for(int i=0;i<95;i++) {
        vTaskDelay(pdMS_TO_TICKS(1000));
        if (microlink_get_state(ml)==ML_STATE_CONNECTED) {
            if(!joined) {
                char ip[20];
                microlink_ip_to_str(microlink_get_vpn_ip(ml),ip);
                printf("SR JOINED %s\n",ip);
                joined=true;
            }
            puts("SR TCP");
            if (roundtrip(ml)) {
                // Snapshot only. The path can change while a request is in flight.
                for (int n = 0; n < microlink_get_peer_count(ml); ++n) {
                    microlink_peer_info_t info = {0};
                    if (microlink_get_peer_info(ml, n, &info) == ESP_OK &&
                        info.vpn_ip == microlink_parse_ip(peer)) {
                        puts(info.direct_path ? "SR DIRECT_AVAILABLE" : "SR NO_DIRECT_OBSERVED");
                        break;
                    }
                }
                puts("SR ROUNDTRIP");
                return;
            }
        } else if (i%2==0) printf("SR STATE %d\n",microlink_get_state(ml));
    }
    puts("SR TIMEOUT");
}
