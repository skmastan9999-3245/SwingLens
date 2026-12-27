"""Offline per-symbol breakout event study; not a capital-constrained portfolio."""
import sqlite3
from contextlib import closing
import pandas as pd

def run(db_path, start, end, holding_days=10, cost_bps=30):
    if not 1 <= holding_days <= 252 or not 0 <= cost_bps < 10000:
        raise ValueError("Invalid parameters")
    with closing(sqlite3.connect(db_path)) as db, db:
        data = pd.read_sql_query(
            "SELECT symbol,date,open,high,low,close,volume FROM candles WHERE date<=? ORDER BY symbol,date",
            db, params=(end,))
    trades = []
    for symbol, d in data.groupby("symbol", sort=False):
        d = d.reset_index(drop=True)
        high = d.high.shift(1).rolling(20).max()
        vol = d.volume.shift(1).rolling(20).mean()
        e20 = d.close.ewm(span=20,adjust=False,min_periods=20).mean()
        e50 = d.close.ewm(span=50,adjust=False,min_periods=50).mean()
        signal = (d.close>high)&(d.volume>=1.5*vol)&(vol>0)&(d.close>e20)&(e20>e50)
        last_exit = -1
        for i in signal[signal].index:
            j,k = i+1,i+holding_days
            if j<=last_exit or k>=len(d) or d.date.iloc[j]<start: continue
            entry,exit = float(d.open.iloc[j]),float(d.close.iloc[k])
            if entry<=0 or exit<=0: continue
            ret = exit/entry*(1-cost_bps/20000)/(1+cost_bps/20000)-1
            trades.append(dict(symbol=symbol,signal_date=d.date.iloc[i],entry_date=d.date.iloc[j],exit_date=d.date.iloc[k],entry=entry,exit=exit,net_return=ret))
            last_exit=k
    returns=[t["net_return"] for t in trades]
    return dict(trades=trades,trade_count=len(trades),win_rate=sum(r>0 for r in returns)/len(returns) if returns else None,mean_trade_return=sum(returns)/len(returns) if returns else None,symbols_with_data=int(data.symbol.nunique()),limitations=["Event study only; no portfolio equity curve","Corporate action adjustments and historical universe membership not verified"])
