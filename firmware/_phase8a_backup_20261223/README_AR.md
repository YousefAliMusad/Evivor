# EVIVor — دمج الموديل الحقيقي على Pico 2 W

هذا مشروع Firmware منفصل عن مجلد `blink` الأصلي. لا يحذف ولا يستبدل ملفات المشروع الأصلي.

## ما يحتويه

- موديل EVIVor 1D-CNN INT8 مدمج كـ C++ array.
- TFLite Micro من نسخة `pico-tflmicro` المضمنة في Moonshine Micro v0.1.6 (طرف ثالث، وليست حزمة رسمية من Raspberry Pi أو Google)، مع مصدرها يُجلب بطريقة Git sparse checkout من نفس الـ tag المثبت.
- `evivor_model_replay.uf2`: يشغل الموديل الحقيقي على 8 نوافذ خام من SisFall Validation بدون أي حساسات موصلة.
- `evivor.uf2`: Firmware المستشعرات الفعلي (MPU6050 + MAX30102 + DS18B20) مع استدعاء الموديل الحقيقي.

## أول مرة فقط

1. فك ملف ZIP.
2. افتح مجلد المشروع في VS Code.
3. شغّل `PREPARE_TFLM_DEPENDENCY.cmd` بالنقر المزدوج. هذا ينزّل مجلد Runtime فقط من الوسم المثبت `v0.1.6` في مستودع `moonshine-ai/moonshine` باستخدام sparse checkout؛ لا ينزّل نماذج Moonshine الصوتية. يلزم اتصال إنترنت وGit for Windows.
4. افتح المجلد في Raspberry Pi Pico VS Code Extension واعمل Import Project إذا طلب منك.
5. اختر Pico 2 W / SDK 2.3.1 / Toolchain 15_2_Rel1.
6. نفّذ Compile Project.

## أي UF2 نرفع أولًا؟

ارفع `build/evivor_model_replay.uf2` أولًا. لا توصل الحساسات لهذا الاختبار؛ يمكن إبقاء الأسلاك مفصولة.

بعد النسخ إلى Drive `RP2350` واختفاء القرص، افتح Serial Monitor على COM الخاص بالـ Pico بسرعة 115200.

المتوقع:

- `MODEL_READY`
- `tensor_arena_used=...`
- 8 صفوف Replay
- `REPLAY_SUMMARY | predictions=8/8 | outputs_within_1=8/8 | exact_q=.../8 | result=PASS`

التطابق الدقيق في output INT8 قد يتأثر باختلافات kernel بين TFLM builds؛ لذلك يسجل البرنامج `q_match` و`prediction_match` بشكل منفصل. المهم أن القرار يطابق العينة وأن Output قريب من المرجع. لا نقبل نجاحًا إذا فشلت التهيئة أو AllocateTensors.

## بعد نجاح Replay

`build/evivor.uf2` هو Firmware التشغيل بالحساسات. لا ترفعه إلا بعد رجوع التوصيلات وفحصها. إعداد الـ MPU6050 موجود في `include/evivor_config.h` (I2C0 GP4/GP5، 400 kHz، عنوان 0x68). MAX30102 على 0x57. DS18B20 على GP15 ويحتاج مقاومة 4.7kΩ بين DATA و3V3.

## Model input/preprocessing

- 100 × 6 samples، 50 Hz، نافذة ثانيتين.
- ترتيب القنوات: `ax, ay, az, gx, gy, gz`.
- الوحدات: acceleration بوحدة g، وgyro بوحدة degree/second.
- Z-score باستخدام Mean/Std من التدريب، ثم INT8 quantization.
- Input quantization: scale 0.27644774317741394، zero point 9.
- Output quantization: scale 0.00390625، zero point -128.
- Fall threshold: INT8 output >= 104 (probability >= 0.90625).

## حدود التحقق

هذا المشروع يحتوي على كود الدمج وReplay firmware، لكنه لم يُبنَ داخل بيئة التسليم هذه (لا يوجد Pico SDK أو ARM toolchain هنا). كما أن مصدر TFLM المستخدم نسخة طرف ثالث مبنية على pico-tflmicro مع تعديلات RP2350؛ توافقه على جهازك يجب إثباته بعملية Build فعلية. يجب بناؤه على Windows باستخدام إعدادات Pico SDK المثبتة، ثم اختبار UF2 على Pico فعليًا. إذا فشل البناء، أرسل أول رسالة CMake/compiler/linker error كاملة قبل تغيير SDK أو الـ Toolchain. نجاح Replay يثبت تكامل runtime/weights والمعالجة على عينات محددة، ولا يثبت دقة واقعية عند وضع الحساس على أسفل الظهر. SisFall استُخدم بوضع Waist، بينما موضع EVIVor المستهدف Lower Back؛ يلزم جمع/التحقق من بيانات موضع Lower Back.

## ملفات مهمة

- `src/evivor_inference.cpp`: TFLM interpreter، resolver، quantization، prediction.
- `src/main_replay.cpp`: اختبار Replay بدون Circuit.
- `src/main_hardware.c`: Firmware الحساسات مع الموديل الفعلي.
- `include/evivor_model_config.h`: إعدادات الموديل.
- `include/evivor_validation_replay.h`: 8 نوافذ اختبار خام ومخرجاتها المرجعية.

## إصلاح تعارض FlatBuffers عند البناء

لو ظهر خطأ داخل `schema_generated.h` أو `flatbuffer_utils.h` أو `flexbuffers.h` مثل عدم وجود `GetSizePrefixedRoot` أو `AsInt32` أو `FixedTypedVector::size` أو تعارض قوالب `flatbuffers::Vector`، فالمشكلة غالبًا عدم توافق بين TFLite schema headers ونسخة FlatBuffers الموجودة محليًا. اقفل مهام البناء في VS Code، ثم شغّل `REPAIR_TFLM_DEPENDENCY.cmd` من مجلد المشروع. السكربت ينقل نسخة المكتبة الحالية إلى Backup، وينزّل نسخة `v0.1.6` المثبتة من جديد، ويتحقق من واجهات FlatBuffers المطلوبة، ويحذف مجلد `build` الناتج فقط. لا يغيّر ملفات EVIVor المصدرية أو بيانات الموديل.
