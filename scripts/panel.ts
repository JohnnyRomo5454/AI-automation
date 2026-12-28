import {LocalCrm} from "../src/core/index.ts";
import {panelServer} from "../src/panel/server.ts";
const crm=new LocalCrm(".panel/demo.sqlite");
crm.daily();
panelServer({company:"Taller Olivo",demo:true,render:async({en})=>`<h1>${en?"Today":"Hoy"}</h1><section>${en?"Contacts":"Clientes"} · ${(await crm.listContacts()).length}</section>`,change:async()=>"/"},"http://127.0.0.1:4310").listen(4310,"127.0.0.1");
