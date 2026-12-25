/* Sample businesses. Every name, number and amount here is invented. Text pairs are [English, Spanish]. */
export const SRC = ["Facebook Ads", ["Website", "Página web"], "Google", ["Referral", "Recomendación"]];
export const TODAY = [
  ["Today", "Hoy"],
  ["Tomorrow", "Mañana"],
  ["Wednesday", "Miércoles"],
  ["Thursday", "Jueves"],
  ["Friday", "Viernes"],
];
const RX_SOON = /\b(today|tomorrow|right now|asap|as soon as possible|urgent\w*|hoy|manana|ahora mismo|lo antes posible|cuanto antes)\b/;
const RX_NOT_SOON = /\b(not|no es) urgent\w*|\b(por|en|de) la manana\b/g;
export const canDefault = () => ({ first: true, book: true, remind: true, price: false });
export const passDefault = () => ["price", "upset", "unsure"];
export const BIZ = {
  roofing: {
    w: [
      ["customer", "cliente"],
      ["customers", "clientes"],
      ["Leads", "Clientes"],
    ],
    tab: ["Roofing", "Techos"],
    co: "Acme Roofing",
    who: "Ana Torres",
    times: [540, 660, 780, 960],
    stages: [
      ["New", "Nuevo"],
      ["Talking", "Contactado"],
      ["Quoted", "Cotizado"],
      ["Won", "Ganado"],
    ],
    bookStage: 1,
    quoteStage: 2,
    visit: ["visit", "visita"],
    offerT: [(a, b) => `We can come ${a} or ${b}. Which one works for you?`, (a, b) => `Podemos ir ${a} o ${b}. ¿Cuál te queda mejor?`],
    bookT: [(s) => `Done. Ana will be there ${s}.`, (s) => `Listo. Ana irá ${s}.`],
    priceT: [
      "From our price list: a repair starts at $450 and a new roof at $6,800. The final price comes after a visit.",
      "Según nuestra lista de precios: una reparación empieza en $450 y un techo nuevo en $6,800. El precio final te lo damos después de una visita.",
    ],
    doT: ["Yes, roofs, gutters and skylights are what we do.", "Sí, hacemos techos, canaletas y claraboyas."],
    service: /roof|gutter|shingle|leak|chimney|skylight|flashing|porch|siding|storm|techo|canaleta|teja|goter|chimenea|claraboya|tormenta|granizo/,
    /* "Do you fix cars?" is not for a roofer. */
    verbs: /repair|\bfix|repar|arregl/,
    notOurs:
      /\b(cars?|trucks?|phones?|laptops?|computers?|tvs?|plumb\w*|toilets?|sinks?|pipes?|ac|hvac|air condition\w*|fridges?|electric\w*|carros?|autos?|coches?|celular\w*|computadoras?|plomer\w*|inodoros?|fregaderos?|tuberias?|aire acondicionado|refrigerador\w*|neveras?)\b/,
    urgent: [
      {
        l: ["Water damage", "Filtración de agua"],
        rx: /((my |the )?(roof|ceiling) is )?leak\w*|water (is )?(coming|comes|gets?|getting|dripping|drips|damage)( in)?|flood\w*|gote[aor]\w*|filtra\w*|(entra(ndo)?|met(e|iendo)|cae|cayendo) (el |mucha )?agua|inunda\w*/,
      },
      { l: ["Today or tomorrow", "Hoy o mañana"], rx: RX_SOON, not: RX_NOT_SOON },
      { l: ["More than $10,000", "Más de $10,000"], min: 10000 },
    ],
    won: (n, v) => [`${v} won this month`, `${v} ganados este mes`],
    prev: 18,
    leads: [
      ["Owen Clarke", ["Garage roof", "Techo de garaje"], 1, 0, { wait: "price", when: ["Just now", "Ahora"] }],
      ["Nina Patel", ["Gutter cleaning", "Limpieza de canaletas"], 0, 0, { when: ["20 min", "Hace 20 min"] }],
      ["Sam Reed", ["Chimney flashing", "Sellado de chimenea"], 2, 0, { when: ["1 h ago", "Hace 1 h"] }],
      [
        "Grace Kim",
        ["Wants to move her visit", "Quiere mover su visita"],
        0,
        1,
        { wait: "closed", when: ["2 h ago", "Hace 2 h"], slot: [3, 960] },
      ],
      [
        "Marcus Bell",
        ["Storm damage", "Daño por tormenta"],
        0,
        1,
        { slot: [0, 540], tag: ["Visit done", "Visita hecha"], when: ["Today", "Hoy"] },
      ],
      ["Priya Nair", ["Full roof", "Techo completo"], 1, 1, { slot: [3, 660] }],
      ["Leah Stone", ["Roof inspection", "Inspección de techo"], 1, 1, { slot: [2, 540] }],
      ["Omar Diaz", ["Loose shingles", "Tejas sueltas"], 3, 1, { when: ["3 h ago", "Hace 3 h"] }],
      ["Tom Alvarez", ["Metal roof", "Techo de metal"], 0, 2, { v: 18900, tag: ["Follow-up 2", "Seguimiento 2"], slot: [0, 780] }],
      ["Lucía Herrera", ["Skylight and flashing", "Claraboya"], 0, 2, { v: 6400 }],
      ["Carl Jensen", ["Flat roof", "Techo plano"], 1, 2, { v: 9700 }],
      ["Amy Walsh", ["Porch roof", "Techo del porche"], 0, 2, { v: 6200 }],
      ["Ben Foster", ["Roof replacement", "Cambio de techo"], 0, 3, { v: 14200, tag: ["Paid", "Pagado"] }],
      ["Noor Haddad", ["Garage roof", "Techo de garaje"], 2, 3, { v: 5600, tag: ["Invoice sent", "Factura enviada"], slot: [0, 660] }],
      ["Rita Gomez", ["Barn roof", "Techo de granero"], 3, 3, { v: 8300, tag: ["Paid", "Pagado"] }],
      ["Paul Kerr", ["Roof repair", "Reparación de techo"], 0, 3, { v: 5600, tag: ["Paid", "Pagado"] }],
    ],
    chats: {
      "Owen Clarke": [
        ["c", ["Hi, I need a new roof for my garage. How much is it?", "Hola, necesito un techo nuevo para mi garaje. ¿Cuánto cuesta?"]],
        [
          "a",
          [
            "Hi Owen, I'm the AI assistant at Acme Roofing. A person will send you the price. Can I ask the size of the garage?",
            "Hola Owen, soy el asistente de IA de Acme Roofing. Una persona te enviará el precio. ¿Qué tamaño tiene el garaje?",
          ],
        ],
        ["c", ["About 20 by 22 feet", "Unos 6 por 7 metros"]],
      ],
      "Grace Kim": [
        ["c", ["Can I move my visit to Saturday?", "¿Puedo mover mi visita al sábado?"]],
        [
          "a",
          [
            "We don't have visits on weekends. I'll ask the team and a person will answer you.",
            "No tenemos visitas los fines de semana. Le pregunto al equipo y una persona te escribe.",
          ],
        ],
      ],
    },
    samples: [
      {
        n: "Dana Whitfield",
        need: ["Leak over the kitchen", "Gotera en la cocina"],
        src: 0,
        m: [
          "Hi, my roof is leaking over the kitchen. Can someone come today?",
          "Hola, tengo una gotera en la cocina. ¿Alguien puede venir hoy?",
        ],
        pick: 0,
      },
      {
        n: "Victor Lane",
        need: ["New roof", "Techo nuevo"],
        src: 2,
        m: ["Hello! How much is a new roof for a small house?", "¡Hola! ¿Cuánto cuesta un techo nuevo para una casa pequeña?"],
      },
      {
        n: "Elena Ruiz",
        need: ["Gutter cleaning", "Limpieza de canaletas"],
        src: 1,
        m: ["Hi, can you clean my gutters on Wednesday?", "Hola, ¿pueden limpiar mis canaletas el miércoles?"],
        pick: 1,
      },
    ],
    ownerPrice: [
      "Hi {n}, this is Ana. The price for your garage roof is $5,200. Do you want to go ahead?",
      "Hola {n}, soy Ana. El precio de tu techo es $5,200. ¿Quieres seguir adelante?",
    ],
    tryT: ["Water is coming in through the ceiling. How much to fix it today?", "Entra agua por el techo. ¿Cuánto cuesta arreglarlo hoy?"],
    first: (n) => [`Hi, I need help with this: ${n[0].toLowerCase()}.`, `Hola, necesito ayuda con esto: ${n[1].toLowerCase()}.`],
  },
  clinic: {
    w: [
      ["patient", "paciente"],
      ["patients", "pacientes"],
      ["Patients", "Pacientes"],
    ],
    tab: ["Clinic", "Clínica"],
    co: "Harbor Clinic",
    who: "Dr. Lena Ortiz",
    times: [540, 630, 900, 990],
    med: true,
    stages: [
      ["New", "Nuevo"],
      ["Talking", "Contactado"],
      ["Booked", "Con cita"],
      ["Visited", "Atendido"],
    ],
    bookStage: 2,
    quoteStage: null,
    visit: ["appointment", "cita"],
    offerT: [(a, b) => `We have ${a} or ${b}. Which one do you want?`, (a, b) => `Tenemos ${a} o ${b}. ¿Cuál prefieres?`],
    bookT: [(s) => `Done. Your appointment is ${s}.`, (s) => `Listo. Tu cita es ${s}.`],
    priceT: [
      "From our price list: a cleaning is $95 and a first check-up is $60.",
      "Según nuestra lista de precios: una limpieza cuesta $95 y una primera consulta $60.",
    ],
    doT: [
      "Yes, we do check-ups, cleanings, whitening, fillings, crowns and braces.",
      "Sí, hacemos revisiones, limpiezas, blanqueamientos, empastes, coronas y frenos.",
    ],
    service: /tooth|teeth|clean|check|filling|brace|crown|whiten|diente|muela|limpieza|revision|corona|relleno|empaste|frenos|blanquea/,
    urgent: [
      {
        l: ["Pain or a broken tooth", "Dolor o un diente roto"],
        rx: /((strong|bad|severe) )?(tooth |teeth )?(\bpain\b|\bhurts?\b( a lot)?)|toothache|\b(chipped|broke|broken|cracked|lost|knocked out)( (a|my|his|her|the))?( (front|back))? (tooth|filling|crown)|dolor( fuerte)?|me duele( mucho)?|se (me |le )?(rompio|quebro|partio|cayo) (un |una |el |la )?(diente|muela|corona|empaste)/,
      },
      { l: ["Bleeding", "Sangrado"], rx: /bleed\w*|sangr\w*/ },
      { l: ["Today or tomorrow", "Hoy o mañana"], rx: RX_SOON, not: RX_NOT_SOON },
    ],
    won: (n) => [`${n} patients seen this month`, `${n} pacientes atendidos este mes`],
    prev: 14,
    leads: [
      [
        "Hugo Brandt",
        ["Question about pills", "Pregunta por sus pastillas"],
        2,
        2,
        { wait: "medical", when: ["Just now", "Ahora"], slot: [4, 630] },
      ],
      ["Ruth Adler", ["Whitening", "Blanqueamiento"], 0, 0, { when: ["15 min", "Hace 15 min"] }],
      ["Ken Mori", ["First check-up", "Primera consulta"], 2, 0, { when: ["40 min", "Hace 40 min"] }],
      [
        "Isla Grant",
        ["Wants to talk to a person", "Quiere hablar con una persona"],
        1,
        1,
        { wait: "person", when: ["1 h ago", "Hace 1 h"] },
      ],
      ["Dev Shah", ["Filling", "Empaste"], 2, 1, { when: ["2 h ago", "Hace 2 h"] }],
      ["Zoe Marsh", ["Braces check", "Revisión de frenos"], 3, 1, { when: ["3 h ago", "Hace 3 h"] }],
      ["Theo Blake", ["Cleaning", "Limpieza"], 2, 2, { slot: [1, 540] }],
      ["Marta Silva", ["Crown", "Corona"], 1, 2, { slot: [2, 900] }],
      ["Jon Pike", ["Check-up", "Revisión"], 2, 2, { slot: [3, 630] }],
      ["Aisha Noor", ["Cleaning", "Limpieza"], 0, 3, { v: 95, slot: [0, 540], tag: ["Paid", "Pagado"] }],
      ["Eli Watts", ["Filling", "Empaste"], 2, 3, { v: 180, slot: [0, 630], tag: ["Paid", "Pagado"] }],
      ["Clara Voss", ["Check-up", "Revisión"], 1, 3, { v: 60, tag: ["Paid", "Pagado"] }],
    ],
    chats: {
      "Hugo Brandt": [
        ["c", ["Can I move my appointment to Friday?", "¿Puedo mover mi cita al viernes?"]],
        [
          "a",
          [
            "We have Friday at 10:30 or Friday at 3:00. Which one do you want?",
            "Tenemos el viernes a las 10:30 o el viernes a las 3:00. ¿Cuál prefieres?",
          ],
        ],
        ["c", ["10:30 please", "10:30 por favor"]],
        ["a", ["Done. Your appointment is Friday at 10:30.", "Listo. Tu cita es el viernes a las 10:30."]],
        ["c", ["Can I take my pills before I go?", "¿Puedo tomar mis pastillas antes de ir?"]],
        [
          "a",
          [
            "I can't give medical advice. A person from the clinic will answer you. If it is an emergency, call your local emergency number.",
            "No puedo dar consejos médicos. Una persona de la clínica te contestará. Si es una emergencia, llama al número de emergencias de tu zona.",
          ],
        ],
      ],
      "Isla Grant": [
        ["c", ["I want to talk to a person please", "Quiero hablar con una persona por favor"]],
        [
          "a",
          [
            "Hi Isla, I'm the AI assistant at Harbor Clinic. Of course. A person will answer you here.",
            "Hola Isla, soy el asistente de IA de Harbor Clinic. Claro. Una persona te contestará aquí.",
          ],
        ],
      ],
    },
    samples: [
      {
        n: "Maya Brooks",
        need: ["Tooth pain", "Dolor de muela"],
        src: 2,
        m: ["Hi, my tooth hurts a lot. Can you see me today?", "Hola, me duele mucho una muela. ¿Me pueden atender hoy?"],
        pick: 0,
      },
      {
        n: "Leo Park",
        need: ["Question about medicine", "Pregunta por su medicina"],
        src: 1,
        m: ["Should I take my medicine before the cleaning?", "¿Debo tomar mi medicina antes de la limpieza?"],
      },
      {
        n: "Nadia Cole",
        need: ["Cleaning", "Limpieza"],
        src: 0,
        m: ["Hello, I want a cleaning on Thursday", "Hola, quiero una limpieza el jueves"],
        pick: 1,
      },
    ],
    ownerPrice: ["Hi {n}, a cleaning is $95. Do you want an appointment?", "Hola {n}, una limpieza cuesta $95. ¿Quieres una cita?"],
    tryT: ["My tooth hurts a lot. Can I take my pills and come today?", "Me duele mucho una muela. ¿Puedo tomar mis pastillas e ir hoy?"],
    first: (n) => [`Hi, I'm writing about this: ${n[0].toLowerCase()}.`, `Hola, escribo por esto: ${n[1].toLowerCase()}.`],
  },
  agency: {
    w: [
      ["client", "cliente"],
      ["clients", "clientes"],
      ["Leads", "Clientes"],
    ],
    tab: ["Agency", "Agencia"],
    co: "Northside Studio",
    who: "Alex Moreno",
    times: [600, 690, 870, 960],
    stages: [
      ["New", "Nuevo"],
      ["Talking", "Contactado"],
      ["Quoted", "Cotizado"],
      ["Won", "Ganado"],
    ],
    bookStage: 1,
    quoteStage: 2,
    visit: ["call", "llamada"],
    offerT: [
      (a, b) => `Alex can call you ${a} or ${b}. Which one works for you?`,
      (a, b) => `Alex te puede llamar ${a} o ${b}. ¿Cuál te queda mejor?`,
    ],
    bookT: [(s) => `Done. Alex will call you ${s}.`, (s) => `Listo. Alex te llamará ${s}.`],
    priceT: [
      "From our price list: a website starts at $3,500 and monthly ads at $900.",
      "Según nuestra lista de precios: una página web empieza en $3,500 y los anuncios en $900 al mes.",
    ],
    doT: [
      "Yes, we do websites, online stores, ads, logos, brands and SEO.",
      "Sí, hacemos páginas web, tiendas en línea, anuncios, logos, marcas y SEO.",
    ],
    service: /website|web|\bads?\b|seo|logo|brand|shop|store|campaign|online (orders?|sales)|sell(ing)? online|pagina|tienda|anuncio|marca|campana|redes|(pedidos|vender|ventas) (en linea|por internet)/,
    urgent: [
      {
        l: ["The site is down", "La página no funciona"],
        rx: /\b(site|website|web|page|store|shop)('s| is| was| got| has been)? (down|hacked|broken|offline|not (working|loading|opening))|\b(pagina|web|sitio|tienda)( en linea| web)? (esta |fue |se )?(caid[oa]|cayo|hackead[oa]|hackearon|no (funciona|carga|abre|sirve))|hackearon/,
      },
      { l: ["Launch or deadline", "Lanzamiento o fecha límite"], rx: /launch\w*|deadline|lanzamiento|lanzamos|fecha limite/ },
      { l: ["Today or tomorrow", "Hoy o mañana"], rx: RX_SOON, not: RX_NOT_SOON },
      { l: ["More than $10,000", "Más de $10,000"], min: 10000 },
    ],
    won: (n, v) => [`${v} won this month`, `${v} ganados este mes`],
    prev: 14,
    leads: [
      [
        "Ivy Chen",
        ["Wants to talk about her budget", "Quiere hablar de su presupuesto"],
        1,
        0,
        { wait: "person", when: ["Just now", "Ahora"] },
      ],
      ["Felix Ward", ["Online store", "Tienda en línea"], 2, 0, { when: ["30 min", "Hace 30 min"] }],
      ["Bea Lund", ["Logo", "Logo"], 3, 0, { when: ["1 h ago", "Hace 1 h"] }],
      ["Raj Mehta", ["Monthly ads", "Anuncios mensuales"], 1, 1, { slot: [1, 600] }],
      ["Sofia Lind", ["New website", "Página web nueva"], 0, 1, { slot: [2, 870] }],
      ["Max Doyle", ["SEO", "SEO"], 2, 1, { when: ["4 h ago", "Hace 4 h"] }],
      ["Nora Quinn", ["Brand and website", "Marca y página web"], 3, 2, { v: 12800, tag: ["Follow-up 1", "Seguimiento 1"] }],
      ["Jude Hale", ["Online store", "Tienda en línea"], 1, 2, { v: 7400 }],
      ["Tara Boyd", ["Campaign", "Campaña"], 1, 2, { v: 4200, slot: [0, 600] }],
      ["Lina Frost", ["New website", "Página web nueva"], 3, 3, { v: 6500, tag: ["Paid", "Pagado"] }],
      ["Cole Reyes", ["Monthly ads", "Anuncios mensuales"], 1, 3, { v: 2700, tag: ["Paid", "Pagado"] }],
      ["Pam Ortega", ["Brand", "Marca"], 2, 3, { v: 5300, tag: ["Invoice sent", "Factura enviada"], slot: [0, 690] }],
    ],
    chats: {
      "Ivy Chen": [
        ["c", ["Can I talk to a person about my budget?", "¿Puedo hablar con una persona sobre mi presupuesto?"]],
        [
          "a",
          [
            "Hi Ivy, I'm the AI assistant at Northside Studio. Of course. A person will answer you here.",
            "Hola Ivy, soy el asistente de IA de Northside Studio. Claro. Una persona te contestará aquí.",
          ],
        ],
      ],
    },
    samples: [
      {
        n: "Aaron Tate",
        need: ["Website for a launch", "Página para un lanzamiento"],
        src: 1,
        m: [
          "We need a website before our launch. The budget is $15,000.",
          "Necesitamos una página web antes del lanzamiento. Tenemos $15,000.",
        ],
        pick: 0,
      },
      {
        n: "Mina Rowe",
        need: ["Monthly ads", "Anuncios mensuales"],
        src: 0,
        m: ["Hi! What is the price for monthly ads?", "¡Hola! ¿Qué precio tienen los anuncios mensuales?"],
      },
      {
        n: "Gus Hart",
        need: ["Online store", "Tienda en línea"],
        src: 2,
        m: ["Hello, I want an online store. Can we talk on Friday?", "Hola, quiero una tienda en línea. ¿Podemos hablar el viernes?"],
        pick: 1,
      },
    ],
    ownerPrice: [
      "Hi {n}, this is Alex. The price for your project is $4,900. Do you want to go ahead?",
      "Hola {n}, soy Alex. El precio de tu proyecto es $4,900. ¿Quieres seguir adelante?",
    ],
    tryT: [
      "We launch on Friday and need a website. What does it cost?",
      "Lanzamos el viernes y necesitamos una página web. ¿Cuánto cuesta?",
    ],
    first: (n) => [`Hi, I'm interested in this: ${n[0].toLowerCase()}.`, `Hola, me interesa esto: ${n[1].toLowerCase()}.`],
  },
};
export const REASON = {
  price: ["Asking for a price", "Pide un precio"],
  person: ["Wants to talk to a person", "Quiere hablar con una persona"],
  upset: ["Is upset", "Está molesto"],
  medical: ["Asks for medical advice", "Pide un consejo médico"],
  closed: ["Wants a day you are closed", "Pide un día que no trabajas"],
  cancel: ["Wants to cancel", "Quiere cancelar"],
  date: ["Asks for a day outside this week", "Pide un día fuera de esta semana"],
  unsure: ["The assistant is not sure", "El asistente no está seguro"],
  nofirst: ["Nobody has answered yet", "Nadie le ha contestado"],
  nobook: ["Wants a time", "Quiere una cita"],
  wrote: ["Wrote back to you", "Te volvió a escribir"],
  yes: ["Said yes to the price", "Aceptó el precio"],
};
