#!/bin/sh
cd /root/vara-bench
for t in py-interpreter gemini-tool-calls doctor-verdict; do
  node bench.mjs run vara claude-sonnet-5-5 $t 1 0.20
  node bench.mjs run cc claude-sonnet-5-5 $t 1 0.20
done
echo SONNET-DONE
