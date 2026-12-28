# yunet.bin

The weights of YuNet, a small face detector by Shiqi Yu and others, MIT licence (copyright 2020 Shiqi Yu).

- From: `face_detection_yunet_2023mar.onnx` in <https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet>
- SHA-256 of that file: `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`
- Made with `tools/faces.py`, which keeps the numbers as they are. Where the eyes, nose and mouth are comes last in the file.

It finds where faces are. It can't tell whose they are.

# sface.bin

The weights of SFace, which turns a face into 128 numbers, by Yaoyao Zhong and others. Apache licence 2.0, in full in `LICENSE-sface.txt`.

- From: `face_recognition_sface_2021dec.onnx` in <https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface>
- SHA-256 of that file: `0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79`
- Changed: made with `tools/faces.py`, which rounds the weights to whole numbers from -127 to 127 with a scale for each channel, and folds each rescaling step into the layer before it. That makes it a quarter of the size.

A phone only fetches it when there's someone to recognise. Who may be recognised, and what is kept, is in `supabase/migrations/0022_recognise.sql`.

# yunet.bin's licence


Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
