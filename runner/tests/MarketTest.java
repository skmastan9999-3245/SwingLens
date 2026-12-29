import java.nio.*;
public class MarketTest {
    public static void main(String[] args){
        Market.ids.put(42L,"SIM");
        var b=ByteBuffer.allocate(188);
        b.putShort((short)1).putShort((short)184);
        int t=1736135100;
        b.putInt(4,42).putInt(8,12345).putInt(20,800).putInt(48,t);
        Market.decode(b.array());
        Market.Instrument q=Market.state.get("SIM");
        assert q.price==123.45 && q.vol==800 && q.bars[0].partial;
        Market.tick("SIM",t+60,124,822);
        Market.tick("SIM",t+59,50,823);
        Market.tick("SIM",t+62,125,831);
        Market.tick("SIM",t+64,121,840);
        var c=q.bars[0];
        assert c.o==124 && c.h==125 && c.l==121 && c.c==121 && c.volume==40 && !c.partial;
        Market.interrupted();
        Market.tick("SIM",t+66,110,1000);
        assert c.partial && c.volume==40;
        Market.tick("SIM",t+300,119,1001);
        assert q.bars[1].start==t+300 && q.bars[2].start==t;
        Market.decode(new byte[]{1});
        Market.decode(new byte[]{0,1,0,3,0});
        System.out.println("Packet, boundary, volume, reconnect and late tick tests passed");
    }
}
