using System;
using System.Reflection;

// Exercise the actual shipped worker without requiring a music app or artwork.
class CacheCheck {
    static int Main(string[] args) {
        var type = Assembly.LoadFrom(args[0]).GetType("Groby.Deck.WindowsHost.MediaSessionWorker", true);
        var worker = Activator.CreateInstance(type, true);
        var flags = BindingFlags.Instance | BindingFlags.NonPublic;
        var refresh = type.GetMethod("RefreshArtwork",flags);
        var field = type.GetField("artwork",flags);
        var now = DateTime.UtcNow;
        int calls = 0;
        Action<string,int,string,string> step = (key,seconds,value,expected) => {
            Action load = () => { calls++; if(value != null) field.SetValue(worker,value); };
            refresh.Invoke(worker,new object[] {key,now.AddSeconds(seconds),load});
            if ((string)field.GetValue(worker) != expected) throw new Exception("Stale artwork");
        };
        step("first",0,null,"");
        step("first",1,"early","");
        step("first",2,"cover","cover");
        step("first",4,null,"cover");
        step("second",5,null,"");
        step("second",7,"new","new");
        return calls == 5 ? 0 : 1;
    }
}
