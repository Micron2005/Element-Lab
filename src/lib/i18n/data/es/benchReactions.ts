import type { Reaction } from "../../../bench/reactions";

export type ReactionText = {
  name: string;
  mechanism: string;
  effects?: { note?: string };
};

export const REACTION_TEXT_ES: Record<Reaction["id"], ReactionText> = {
  "alginate-calcium": { name: "Alginato y calcio", mechanism: "Los iones de calcio forman uniones iónicas de tipo «caja de huevos» entre las cadenas de alginato." },
  "alginate-fe-zn": { name: "Alginato con hierro, zinc o cobre", mechanism: "Los iones de hierro, zinc o cobre forman uniones iónicas entre las cadenas de alginato." },
  "borax-pva": { name: "Slime elástico de bórax y PVA", mechanism: "Los iones borato unen de forma reversible los grupos diol de las cadenas de PVA.", effects: { note: "Los enlaces reversibles de borato pueden autorrepararse después de estirarlos." } },
  transglutaminase: { name: "Reticulación de proteínas con transglutaminasa", mechanism: "La transglutaminasa forma enlaces covalentes isopeptídicos entre cadenas de proteína." },
  "phenol-oxidase": { name: "Reticulación con tirosinasa o lacasa", mechanism: "Los grupos fenol y catecol oxidados forman enlaces adhesivos de quinona." },
  "hrp-crosslinking": { name: "Reticulación con peróxido y HRP", mechanism: "La HRP usa una pequeña cantidad de peróxido para acoplar grupos compatibles." },
  "catechol-oxidation": { name: "Oxidación de catecol", mechanism: "El oxígeno oxida los grupos catecol y forma quinonas adhesivas.", effects: { note: "La formación de quinonas mejora la adhesión en superficies húmedas." } },
  "catechol-iron": { name: "Coordinación de catecol con hierro", mechanism: "El hierro(III) se coordina con grupos catecol y forma uniones reversibles.", effects: { note: "La coordinación similar a la del biso de los mejillones puede autorrepararse." } },
  "genipin-amine": { name: "Reticulación de proteínas con genipina", mechanism: "La genipina une grupos amina compatibles de proteínas y quitosano.", effects: { note: "La genipina tiñe de azul el material unido. La genipina ya unida es mucho más suave que el glutaraldehído, pero la que no ha reaccionado es tóxica si se ingiere." } },
  "glutaraldehyde-amine": { name: "Reticulación de aminas con glutaraldehído", mechanism: "El glutaraldehído forma enlaces covalentes entre cadenas que contienen aminas." },
  "chitosan-solubility": { name: "Solubilidad del quitosano y complejo polielectrolítico", mechanism: "El quitosano y el alginato disueltos forman un complejo polielectrolítico en la interfaz." },
  "gelatin-thermogel": { name: "Gel térmico de gelatina", mechanism: "Al enfriarse, las cadenas de gelatina se asocian y forman un gel físico reversible.", effects: { note: "La gelatina sin reticular se derrite cerca de la temperatura corporal." } },
  "silk-beta-sheet": { name: "Formación de láminas beta en la seda", mechanism: "Las cadenas de seda se ensamblan en regiones más resistentes y ricas en láminas beta." },
  cyanoacrylate: { name: "Curado del cianoacrilato", mechanism: "La humedad inicia la polimerización aniónica rápida del cianoacrilato." },
  "pu-moisture-cure": { name: "Curado por humedad del poliuretano", mechanism: "La humedad del aire reacciona con el prepolímero y forma una red de uretano." },
  "latex-cure": { name: "Coagulación y vulcanización del látex", mechanism: "El ácido o el calcio coagulan el látex; el azufre caliente forma enlaces cruzados de vulcanización." },
  "protease-digestion": { name: "Digestión por proteasa", mechanism: "Las proteasas cortan cadenas de proteína y también pueden digerir otras enzimas." },
  "sodium-water": { name: "Metal reactivo y agua", mechanism: "El metal reacciona con el agua, libera hidrógeno y calor y deja una base fuerte." },
  "violent-mix": { name: "Reacción violenta", mechanism: "Una sustancia toma electrones con mucha facilidad y otra los cede, así que se libera mucho calor de golpe." },
  "hydride-gas": { name: "Gas mortal del hidrógeno del metal", mechanism: "El hidrógeno recién salido del metal son átomos sueltos un instante, y esos se pegan al arsénico, antimonio, selenio, telurio, fósforo o azufre en vez de emparejarse, y forman un gas mortal a unas pocas partes por millón." },
  "acid-curd": { name: "La proteína se corta con ácido", mechanism: "Cerca de pH 4,6 estas cadenas de proteína pierden su carga, dejan de repelerse y se agrupan." },
  "heat-gel": { name: "La proteína cuaja con calor", mechanism: "El calor despliega las proteínas y las cadenas abiertas se unen entre sí. Al enfriarse no se deshace, como en un huevo cocido." },
  "bicarbonate-bubbles": { name: "Burbujas de ácido y bicarbonato", mechanism: "El ácido y el bicarbonato liberan burbujas de dióxido de carbono." },
  "bath-coagulation": { name: "El baño saca el chorro de su líquido", mechanism: "El líquido del chorro y el del baño se cambian de sitio. Un polímero que el baño no disuelve se queda sin nada en lo que seguir disuelto y sale como hilo." },
  "filler-reinforcement": { name: "Refuerzo con cargas", mechanism: "Las cargas dispersas refuerzan una matriz hasta que predomina la aglomeración; el hierro en polvo puede liberar hidrógeno en medio ácido." },
};
