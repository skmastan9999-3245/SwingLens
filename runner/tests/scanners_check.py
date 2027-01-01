import sys
from pathlib import Path
from datetime import date,timedelta
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from swing_scanners import evaluate, screen, periods

def candles(prices):
    return [[str(date(2000,1,3)+timedelta(days=i//5*7+i%5)),c,c+1,c-1,c,12000]
            for i,c in enumerate(prices)]

bars=candles([100]*1250+[105])
bars[-1][5]=15000
assert evaluate(bars)[0]
assert evaluate(bars[1:])[0] is None
bars[-1][5]=12000
assert evaluate(bars)[0] is False
bars[-1][5]=15000
bars[-1][1]=80
assert evaluate(bars)[0] is False
assert evaluate(candles([101,100]*10+[110]))[1]
assert not evaluate(candles([101,100]*10+[110,111]))[1]
assert not evaluate(candles([100]*200))[2]
assert evaluate(candles(list(range(1,210))))[2:4].count(False)==0
assert evaluate(candles([100]*199))[3] is None
trend=candles([50+i*.08 for i in range(300)])
assert evaluate(trend)[4]
assert not evaluate(candles([100]*300))[4]
assert len(periods([['2020-12-31',1,2,1,2],['2021-01-01',1,2,1,2]]))==1
# Current weekly high must be excluded even if inside the 1,250-day period.
long=candles([100]*5000+[200,110])
long[-1][5]=20000
long[-1][1]=190
assert '960W' in evaluate(long)[0]
day=trend[-1][0]
result=screen(day,{'GOOD':trend+[['2099-01-01',0,0,0,0,0]],'STALE':trend[:-1]},None)
assert result['aligned']==1 and result['groups'][4]['checked']==1
assert result['groups'][4]['matches'][0][0]=='GOOD'
print('Five daily screens, history limits and session alignment passed')

from swing_scanners import fourth_high
prices=[87]*22+[100,98,96,97,99,105,103,101,102,104,110,108,106,107,109,115,114,113,110]
pattern=candles(prices)
pattern[-4][1]=109
pattern[-4][5]=18000
pattern[-1][1]=113
assert fourth_high(pattern[:-4]) is False
assert fourth_high(pattern[:-3])['stage']=='Fourth high watch'
assert fourth_high(pattern[:-1])['stage']=='Stalled'
assert fourth_high(pattern)['confirm']==pattern[-1][0]
assert screen(pattern[-1][0],{'TEST':pattern},None)['groups'][5]['matches'][0][3]['support']==112
pattern[-1][2]=118
assert fourth_high(pattern) is False
pattern[-4][5]=17999
assert fourth_high(pattern[:-3]) is False
print('Three bases, fourth high, volume, stall, breakdown and invalidation passed')
