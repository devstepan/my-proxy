fetch("/config.json").then((r)=>r.json()).then((c)=>{if(c.source)document.getElementById("src").href=c.source;});
