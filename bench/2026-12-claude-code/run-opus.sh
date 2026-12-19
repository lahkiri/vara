#!/bin/sh
cd /root/vara-bench
for t in py-interpreter gemini-tool-calls doctor-verdict; do
  node bench.mjs run vara claude-opus-5-5 $t 1 0.25
  node bench.mjs run cc claude-opus-5-5 $t 1 0.25
done
echo OPUS-DONE
