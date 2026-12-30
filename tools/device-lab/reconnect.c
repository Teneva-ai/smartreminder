// macOS only. The caller selects one checked registry entry while holding the
// firmware lock. Never seize a device, detach a driver or reset a USB bus.
#include <IOKit/IOCFPlugIn.h>
#include <IOKit/usb/IOUSBLib.h>
#include <inttypes.h>
#include <stdio.h>
#include <strings.h>

int main(void) {
    uint64_t entry;
    char serial[18], actual[32];
    if (scanf("%" SCNu64 " %17s", &entry, serial) != 2) return 1;
    io_service_t dev = IOServiceGetMatchingService(kIOMainPortDefault, IORegistryEntryIDMatching(entry));
    if (!dev || !IOObjectConformsTo(dev, "IOUSBHostDevice")) return 2;
    CFTypeRef sn = IORegistryEntryCreateCFProperty(dev, CFSTR("USB Serial Number"), kCFAllocatorDefault, 0);
    if (!sn || CFGetTypeID(sn) != CFStringGetTypeID() ||
        !CFStringGetCString(sn, actual, sizeof actual, kCFStringEncodingASCII) ||
        strcasecmp(serial, actual)) return 3;
    CFRelease(sn);

    IOCFPlugInInterface **plugin = NULL;
    SInt32 score = 0;
    IOReturn result = IOCreatePlugInInterfaceForService(dev, kIOUSBDeviceUserClientTypeID,
                                                       kIOCFPlugInInterfaceID, &plugin, &score);
    IOObjectRelease(dev);
    if (result || !plugin) return 4;
    IOUSBDeviceInterface187 **device = NULL;
    HRESULT err = (*plugin)->QueryInterface(plugin, CFUUIDGetUUIDBytes(kIOUSBDeviceInterfaceID187),
                                           (LPVOID *)&device);
    (*plugin)->Release(plugin);
    if (err || !device) return 5;
    UInt16 vendor, product;
    if ((*device)->GetDeviceVendor(device, &vendor) || (*device)->GetDeviceProduct(device, &product) ||
        vendor != 0x303a || product != 0x1001) return 6;
    result = (*device)->USBDeviceOpen(device);
    if (!result) {
        result = (*device)->USBDeviceReEnumerate(device, 0);
        (*device)->USBDeviceClose(device);
    }
    (*device)->Release(device);
    if (result) fprintf(stderr, "USB reconnect refused (%08x)\n", result);
    return result ? 7 : 0;
}
