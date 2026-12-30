// Emulator-only stack allocation. The SDK's stack watchpoint stays enabled.
#include <sdkconfig.h>
#if !defined(SR_LAB_S3_IDLE) || !defined(CONFIG_IDF_TARGET_ESP32S3)
#error "Only for the Waveshare virtual HCI test image"
#endif
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

extern "C" void __wrap_vApplicationGetIdleTaskMemory(StaticTask_t **tcb,
                                                    StackType_t **stack,
                                                    uint32_t *size) {
  // vTaskStartScheduler calls the IDF callback once per core, before scheduling.
  static StaticTask_t tasks[portNUM_PROCESSORS];
  alignas(16) static StackType_t stacks[portNUM_PROCESSORS][4096];
  static unsigned next;
  configASSERT(next < portNUM_PROCESSORS);
  *tcb = &tasks[next];
  *stack = stacks[next++];
  *size = sizeof(stacks[0]) / sizeof(StackType_t);
}
