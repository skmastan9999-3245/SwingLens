import sqlite3,os,json
from feeds import DATA

class Database:
    def __init__(self,source):
        self.source=source
        self.pg=bool(os.getenv('DATABASE_URL'))
        if self.pg:
            import psycopg
            self.conn=psycopg.connect(os.environ['DATABASE_URL'],connect_timeout=10)
        else:
            self.conn=sqlite3.connect(DATA/'swinglens.db',check_same_thread=False,timeout=15)
            self.conn.execute('pragma journal_mode=WAL')
        self.conn.execute('''create table if not exists history(
           source text,kind text,symbol text,period integer,stamp bigint,record text,
           primary key (source,kind,symbol,period,stamp))''')
        if source in ('csv','replay'):
            self.conn.execute(self.sql("delete from history where source=?"),(source,))
        self.conn.commit()
    def sql(self,q):
        return q.replace('?','%s') if self.pg else q
    def save(self,rows):
        if not rows:return
        query=self.sql('''insert into history values (?,?,?,?,?,?)
        on conflict(source,kind,symbol,period,stamp) do update set record=excluded.record''')
        with self.conn.cursor() if self.pg else self.conn as con:
            con.executemany(query,[(self.source,k,b['s'],b['m'],b['t'],json.dumps(b)) for k,b in rows])
        self.conn.commit()
    def history(self):
        q=self.sql("select record from history where source=? and kind='bar' and period=5 order by stamp")
        a={}
        for row in self.conn.execute(q,(self.source,)):
            b=json.loads(row[0])
            if not b['partial']:a.setdefault(b['s'],[]).append(b)
        self.conn.commit()
        return a
    def close(self):self.conn.close()
