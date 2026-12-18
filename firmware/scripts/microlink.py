"""Build the pinned, transport-adapted component for Waveshare only."""
import hashlib
import os
from pathlib import Path
import subprocess

Import("env")
probe = Path(env["PROJECT_DIR"]).parent / "experiments/waveshare-microlink"
stage = Path(env.subst("$PROJECT_DIR/.pio/microlink"))
stage.mkdir(parents=True, exist_ok=True)
archive = Path(os.environ.get("ML_ARCHIVE", stage / "ml.tar.gz"))
if not archive.exists():
    rev = 'ebfd26ac770422f84492756efc298a11363d0f30'
    subprocess.run(["curl", "-fsSL", "--retry", "2", "--max-time", "120",
                    "https://codeload.github.com/CamM2325/microlink/tar.gz/" + rev,
                    "-o", str(archive)], check=True)
prepare = probe / "prepare.py"
digest = hashlib.sha256(prepare.read_bytes() + (probe / "control.inc").read_bytes()
                        + archive.read_bytes() + Path(env.subst("$PROJECT_DIR/scripts/microlink.py")).read_bytes()).hexdigest()
root = stage / digest
stamp = root / "ready"
if not stamp.exists():
    path = subprocess.check_output(["python3", str(prepare), str(archive), str(root)], text=True).strip()
    src = Path(path) / "microlink/src"
    # The Arduino 2 core uses ESP-IDF 4.4 and mbedTLS 2.x. WSS owns its
    # socket, so leave the raw coordination descriptor at -1.
    def adapt(file, old, new):
        dest = src / file
        source = dest.read_text()
        if old not in source:
            raise ValueError("Unexpected MicroLink source in " + file)
        dest.write_text(source.replace(old, new))

    for name in ("ml_coord.c", "nacl_box.c"):
        for op in ("ENTER_CRITICAL", "EXIT_CRITICAL"):
            adapt(name, "task" + op, "port" + op)
    adapt("ml_coord.c", "check_removed:", "check_removed: ;")
    adapt("ml_derp.c", "mbedtls_ssl_conf_max_tls_version(&ml->derp.ssl_conf, MBEDTLS_SSL_VERSION_TLS1_2)",
          "mbedtls_ssl_conf_max_version(&ml->derp.ssl_conf, 3, 3)")
    adapt("control.inc", "ml->coord_sock = esp_transport_get_socket(sr_tls);\n    if (ml->coord_sock < 0) goto fail;", "")
    adapt("microlink.c", "esp_netif_get_default_netif()", 'esp_netif_get_handle_from_ifkey("WIFI_STA_DEF")')
    adapt("microlink.c", "esp_netif_find_if(lan_netif_up, NULL)", "NULL")
    adapt("microlink.c", "CONFIG_ML_PRIORITY_PEER_IP", '""')
    adapt("microlink.c", "CONFIG_ML_DEVICE_NAME", '"SmartReminder"')
    adapt("control.inc", 'puts("SR WSS");', '')
    adapt("control.inc", 'puts("SR CONTROL_ERROR");', '')
    stamp.write_text(path)
ml = Path(stamp.read_text()) / "microlink"
wg = ml / "components/wireguard_lwip/src"
env.Append(CPPPATH=[str(ml/"include"), str(ml/"src"), str(wg), str(wg/"crypto/refc")],
           CPPDEFINES=["SR_MICROLINK", "WIREGUARD_CRYPTO_REFC",
                       ("CONFIG_ML_MAX_PEERS",8), ("CONFIG_ML_DERP_REGION",9),
                       ("CONFIG_ML_NVS_MAX_PEERS",16), ("CONFIG_ML_H2_BUFFER_SIZE_KB",64),
                       ("CONFIG_ML_JSON_BUFFER_SIZE_KB",64), ("CONFIG_ML_UDP_RX_TASK_PRIO",7),
                       ("CONFIG_ML_FILTER_MAX_ENTRIES",4096), "CONFIG_ML_DERP_VERIFY_CERT",
                       "CONFIG_ML_PACKET_FILTER_ENFORCE", ("CONFIG_ML_STOP_TIMEOUT_MS",30000)])
env.BuildSources("$BUILD_DIR/microlink", str(ml/"src"),
                 src_filter="+<*.c> -<ml_config_httpd.c> -<ml_at_socket.c> -<ml_cellular.c> -<ml_net_switch.c>")
env.BuildSources("$BUILD_DIR/wg", str(wg), src_filter="+<*.c> +<crypto/refc/*.c>")
