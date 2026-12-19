#!/bin/sh
cd /root/vara-bench
for t in gemini-tool-calls long-prompt-cap doctor-verdict approval-route stop-restart append-only-state; do
  node bench.mjs run vara claude-haiku-5-5 $t 1 0.06
  node bench.mjs run cc claude-haiku-5-5 $t 1 0.06
done
echo HAIKU-R1-DONE
