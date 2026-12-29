"""Finite synthetic pipe benchmark. No broker, database or orders."""
from pathlib import Path
import sys,time,subprocess
base=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base))
from server import Hub
n=int(sys.argv[1]) if len(sys.argv)>1 else 3000
assert 1<=n<=5000
t=1736135100
batch=''.join(f'SIM{i},{t+j},100.{j:02d},{100+j}\n' for j in range(61) for i in range(n))
p=subprocess.Popen(['java','-cp',str(base/'build'),'Market','replay'],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
start=time.perf_counter()
result=p.communicate(batch.encode(),timeout=60)[0].decode()
s=Hub()
for line in result.splitlines():s.apply(line)
sec=time.perf_counter()-start
assert len(s.quotes)==n and sum(len(v) for v in s.bars.values())==n
assert all(q['volume']==160 for q in s.quotes.values())
print(f'{61*n:,} synthetic input ticks, {len(s.quotes)} stocks, {n} closed 1m bars, {sec:.2f} seconds. JVM startup and Python parsing included.')
