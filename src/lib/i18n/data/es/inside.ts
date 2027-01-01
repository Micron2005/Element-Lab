import type { Product } from "../../../bench/types";
import type { LessonId, LessonText, Leveled } from "../../../inside/lessons";
import type { ProductStructureId } from "../../../inside/structures";

export const LESSONS_ES: Record<LessonId, LessonText> = {
  "alginate-calcium": {
    what: {
      simple: "El calcio sujeta dos cadenas de alga a la vez y las mantiene unidas. Si eso ocurre miles de veces, el líquido se convierte en gel.",
      standard: "Cada ion de calcio tiene carga 2+. Las cadenas de alginato llevan grupos –COO⁻ negativos. Un calcio atrae grupos de dos cadenas, así que las une casi al instante.",
      deeper: "Las partes rígidas y plegadas de guluronato de dos cadenas se alinean con los iones de calcio en los huecos, como huevos en su cartón. El sodio solo tiene una carga, así que no puede sujetar dos cadenas.",
    },
    why: {
      simple: "Los enlaces mantienen su forma. Pero se sostienen por atracción, no están pegados para siempre, así que queda blando y se puede romper.",
      standard: "Los enlaces forman una red que atrapa agua, por eso mantiene su forma como un sólido. Son atracciones entre cargas, así que el agua salada o el citrato pueden sacar el calcio y aflojarla.",
      deeper: "Con más guluronato hay más uniones y el gel es más rígido y quebradizo. La red es iónica y puede abrirse bajo carga: es fuerte cuando está seca y alineada, y débil cuando está hinchada de agua.",
    },
    change: "Quita el calcio.",
  },
  "alginate-fe-zn": {
    what: {
      simple: "Los iones de metal sujetan las cadenas de alga y las atan entre sí, y el líquido se convierte en gel.",
      standard: "El hierro lleva carga 3+; el zinc y el cobre, 2+. Los grupos –COO⁻ del alginato son negativos, así que cada ion atrae grupos de más de una cadena y las une.",
      deeper: "El hierro(III) puede sujetar grupos carboxilato de hasta tres cadenas, y eso da una red más cerrada que con el zinc. El zinc se une con menos fuerza y de forma menos selectiva que el calcio.",
    },
    why: {
      simple: "Muchos enlaces pequeños mantienen las cadenas en su sitio, así que conserva su forma.",
      standard: "Más carga significa una atracción más fuerte, por eso el hierro da un gel más firme que el zinc. El hierro también lo tiñe de marrón.",
      deeper: "La luz y los reductores suaves convierten el hierro(III) en hierro(II), que sujeta peor. Por eso se puede hacer que los geles de alginato de hierro se disuelvan cuando se desee.",
    },
    change: "Quita la sal metálica.",
  },
  "borax-pva": {
    what: {
      simple: "El bórax engancha las largas cadenas de plástico. Los ganchos se abren y se cierran sin parar, y eso forma el slime.",
      standard: "En agua, el bórax da iones borato. Un ion borato se enlaza con grupos –OH de dos cadenas de PVA y hace de puente. Los puentes se rompen y se vuelven a formar todo el tiempo.",
      deeper: "El borato, B(OH)₄⁻, se condensa con pares de grupos –OH vecinos y da un boro con cuatro enlaces y carga negativa. Hace falta un pH cercano a 8 o mayor; en ácido vuelve a ser ácido bórico y se suelta.",
    },
    why: {
      simple: "Si tiras despacio, los ganchos tienen tiempo de moverse y fluye. Si tiras rápido, no lo tienen y se parte.",
      standard: "Los enlaces duran solo un momento. Al tirar despacio pueden cambiar de pareja, así que fluye. Al tirar rápido no, y se comporta como un sólido. Los trozos rotos se vuelven a unir por la misma razón.",
      deeper: "Esto es la viscoelasticidad: lo que ves depende de si tiras más rápido o más despacio que lo que dura un enlace.",
    },
    change: "Quita el bórax.",
  },
  transglutaminase: {
    what: {
      simple: "La enzima es una máquina diminuta que une cadenas de proteína con enlaces fuertes.",
      standard: "La transglutaminasa une dos piezas de las proteínas: glutamina en una cadena y lisina en otra. El enlace nuevo es covalente, así que las dos cadenas comparten electrones.",
      deeper: "Una cisteína de la enzima ataca la cadena lateral de la glutamina y libera amoníaco. Después la lisina ocupa su lugar y forma un enlace isopeptídico. La enzima queda como al principio y vuelve a empezar.",
    },
    why: {
      simple: "Los enlaces nuevos no se funden, así que el gel mantiene su forma cuando se calienta.",
      standard: "La gelatina normal se sostiene por atracciones débiles que se funden cerca de la temperatura del cuerpo. Los enlaces covalentes no se funden, así que el gel sigue firme. En cocina la llaman pegamento de carne.",
      deeper: "Por encima de su temperatura de trabajo, la enzima pierde su forma y se detiene. El número de enlaces, y por tanto la rigidez, depende del tiempo, la temperatura y el pH.",
    },
    change: "Calienta la mezcla a 90 °C desde el principio.",
  },
  "phenol-oxidase": {
    what: {
      simple: "La enzima usa oxígeno del aire para volver reactivas algunas partes de las cadenas. Esas partes se pegan entre sí.",
      standard: "La enzima quita hidrógeno a los anillos de fenol o catecol y los convierte en quinonas. Las quinonas se enlazan con facilidad, así que unen las cadenas.",
      deeper: "Las quinonas reaccionan con aminas y entre ellas (adición de Michael, bases de Schiff, unión de anillos). Los productos absorben luz visible y la mezcla se vuelve marrón, igual que una manzana cortada.",
    },
    why: {
      simple: "Los enlaces nuevos unen las cadenas y también se agarran a las superficies, así que queda más pegajoso.",
      standard: "Algunos anillos reactivos se enlazan con otras cadenas y lo hacen más fuerte. Otros se enlazan con la superficie y hacen que se pegue.",
      deeper: "Hay que elegir un equilibrio. Los catecoles gastados en enlaces ya no agarran la superficie, así que demasiada oxidación da un pegamento más fuerte pero menos pegajoso.",
    },
    change: "Quita la enzima.",
  },
  "hrp-crosslinking": {
    what: {
      simple: "La enzima usa un poco de peróxido de hidrógeno para activar partes de la proteína, y esas partes se unen.",
      standard: "La HRP usa peróxido de hidrógeno para quitar un hidrógeno a los anillos de tirosina. Dos de estos anillos reactivos se encuentran y se enlazan, y eso ata dos cadenas.",
      deeper: "El hierro del grupo hemo de la enzima pasa a una forma hierro–oxígeno de alta energía y produce dos radicales tirosilo en cada ciclo. Dos radicales se unen y dan ditirosina. Demasiado peróxido destruye el hemo.",
    },
    why: {
      simple: "Los enlaces nuevos forman una red, así que se endurece en segundos.",
      standard: "Los enlaces son covalentes, así que el gel no se funde. Se forma rápido porque cada enzima hace el trabajo muchas veces por segundo.",
      deeper: "Se puede ajustar con el peróxido: muy poco deja pocos enlaces y demasiado destruye la enzima. La mejor cantidad está en el medio.",
    },
    change: "Quita el peróxido de hidrógeno.",
  },
  "catechol-oxidation": {
    what: {
      simple: "El oxígeno del aire cambia partes del pegamento para que puedan unirse a casi cualquier cosa. Los mejillones usan el mismo truco.",
      standard: "Un catecol es un anillo con dos grupos –OH vecinos. En un medio algo básico, el oxígeno le quita dos hidrógenos y deja una quinona, que se enlaza con facilidad a superficies y a otras cadenas.",
      deeper: "La base quita primero un protón, y eso hace que el catecol se oxide mucho mejor. En ácido, los grupos –OH conservan sus protones y la reacción se frena. Los mejillones controlan el pH para elegir el momento.",
    },
    why: {
      simple: "Los dos grupos –OH pueden apartar el agua y agarrarse, así que pega incluso mojado.",
      standard: "El agua suele estropear los pegamentos porque cubre antes la superficie. Los catecoles se unen con fuerza suficiente para apartarla, y después las quinonas fijan las capas entre sí.",
      deeper: "El catecol se pega a la superficie y la quinona endurece el pegamento. Un buen pegamento necesita las dos cosas, así que importa cuánto se oxida.",
    },
    change: "Hazlo en nitrógeno, sin oxígeno.",
  },
  "catechol-iron": {
    what: {
      simple: "Un átomo de hierro sujeta hasta tres brazos pegajosos a la vez, y eso ata las cadenas.",
      standard: "El hierro(III) atrae los pares de oxígeno de los grupos catecol. Por encima de pH 9,1 un hierro sujeta tres catecoles de tres cadenas distintas; de pH 5,6 a 9,1 sujeta dos.",
      deeper: "Cada catecol aporta dos oxígenos, así que tres llenan los seis lugares alrededor del hierro. Con un pH más bajo solo caben uno o dos, y el color pasa de rojo a morado y a verde.",
    },
    why: {
      simple: "Estos enlaces pueden soltarse y volver a agarrar. Por eso se estira, absorbe energía y puede repararse.",
      standard: "Los enlaces con hierro son fuertes pero no permanentes. Al tirar, algunos se abren primero y absorben energía, y luego se vuelven a formar. Eso lo hace resistente en vez de quebradizo.",
      deeper: "Estos enlaces de sacrificio reparten la carga. Un solo enlace hierro–catecol tiene una fuerza cercana a la de un enlace covalente, y aun así puede volver a formarse.",
    },
    change: "Quita el hierro.",
  },
  "genipin-amine": {
    what: {
      simple: "La genipina, que viene del fruto de la gardenia, une las cadenas despacio con enlaces que duran. La mezcla se vuelve azul mientras actúa.",
      standard: "La genipina reacciona con grupos –NH₂ (amina) de dos cadenas y se convierte en un puente entre ellas. El puente está hecho de enlaces covalentes.",
      deeper: "Una amina abre el anillo de la genipina y lo vuelve a cerrar con nitrógeno dentro. Después se unen otras unidades de genipina. El pigmento azul viene de estos anillos unidos, y su estructura exacta aún se investiga.",
    },
    why: {
      simple: "Los enlaces no se funden ni se van con el agua, así que se mantiene firme.",
      standard: "Tarda horas, pero los enlaces son permanentes. Además, la genipina es mucho menos tóxica que el glutaraldehído, por eso se estudia para geles médicos.",
      deeper: "La reacción lenta da tiempo para moldear el material antes de que endurezca. Con menos aminas o un pH más bajo hay menos puentes, porque las aminas con un protón extra no reaccionan.",
    },
    change: "Quita la genipina.",
  },
  "glutaraldehyde-amine": {
    what: {
      simple: "El glutaraldehído tiene dos extremos reactivos. Cada uno se agarra a una cadena distinta, así que las ata.",
      standard: "Cada extremo es un aldehído (–CHO). Reacciona con una amina (–NH₂) de una cadena y libera agua. Con dos extremos, una molécula une dos cadenas.",
      deeper: "El producto sencillo es una imina (C=N). En agua, el glutaraldehído también se une antes consigo mismo, así que los puentes reales son una mezcla y son más estables que una imina simple.",
    },
    why: {
      simple: "Los enlaces nuevos y fuertes lo hacen firme. Pero el glutaraldehído que sobra es dañino.",
      standard: "Los enlaces son covalentes, así que es fuerte y no se funde. La misma reacción ocurre con las proteínas de tu piel y tus pulmones, y por eso es tóxico.",
      deeper: "Se usa para fijar muestras de microscopio porque inmoviliza las proteínas. Hay que lavar el aldehído que sobra antes de que algo toque tejido vivo.",
    },
    change: "Quita el glutaraldehído.",
  },
  "chitosan-solubility": {
    what: {
      simple: "El ácido da carga positiva a las cadenas de marisco. El otro ingrediente tiene cargas negativas. Lo positivo y lo negativo se atraen.",
      standard: "En un ácido débil, los grupos –NH₂ del quitosano toman H⁺ y pasan a –NH₃⁺. Los grupos negativos del alginato o del citrato los atraen, y las cadenas se unen donde se encuentran.",
      deeper: "Al emparejarse, las cadenas liberan los iones pequeños que las rodeaban. Ese aumento de entropía impulsa el proceso tanto como la atracción. Solo funciona mientras los dos lados tienen carga, más o menos de pH 3,5 a 6.",
    },
    why: {
      simple: "Hay muchas parejas de más y menos en cada cadena, y juntas sujetan bien.",
      standard: "Una pareja de cargas es débil, pero cada cadena tiene cientos. Si cambias el pH, un lado pierde su carga y el material se hincha o se deshace.",
      deeper: "La sal también lo debilita, porque los iones pequeños tapan las cargas. Si se mezcla rápido salen grumos, ya que el complejo se forma antes de que las cadenas se repartan.",
    },
    change: "Quita el ingrediente con cargas negativas.",
  },
  "gelatin-thermogel": {
    what: {
      simple: "Al enfriarse, las cadenas de gelatina se enroscan unas con otras y atrapan agua. Así cuaja la gelatina de postre.",
      standard: "En caliente, las cadenas de gelatina se mueven sueltas. Al enfriarse, partes de tres cadenas se enrollan en una triple hélice sujeta por puentes de hidrógeno. Esos nudos lo unen todo en una red.",
      deeper: "La glicina, en una de cada tres posiciones, es lo bastante pequeña para caber dentro de la hélice, y la prolina y la hidroxiprolina la hacen rígida. La gelatina es colágeno desarmado, y al enfriarse solo se rehace en parte.",
    },
    why: {
      simple: "Los nudos son débiles. Tu boca está lo bastante caliente para deshacerlos, por eso se derrite.",
      standard: "Los puentes de hidrógeno son mucho más débiles que los enlaces covalentes. Cerca de 35 °C las cadenas vibran lo suficiente para romperlos y el gel se funde. Si lo enfrías, cuaja otra vez.",
      deeper: "La firmeza del gel sigue subiendo durante horas mientras crecen las hélices. Un enfriado rápido da muchas uniones pequeñas; uno lento da menos, pero más estables.",
    },
    change: "Caliéntalo a 45 °C.",
  },
  "silk-beta-sheet": {
    what: {
      simple: "Las cadenas de seda se alinean y se traban lado a lado, como un montón de hojas. Eso convierte el líquido en seda sólida.",
      standard: "Al estirar las cadenas, o al quitar agua con alcohol, se colocan lado a lado. Los puentes de hidrógeno las fijan en láminas planas que se apilan en cristales diminutos.",
      deeper: "Los tramos de alanina, o de glicina–alanina, son lo bastante pequeños para empaquetarse como láminas β antiparalelas. Las partes ricas en glicina que hay entre ellos quedan sueltas y actúan como muelles.",
    },
    why: {
      simple: "Los cristales pequeños y duros la hacen fuerte. Las partes sueltas que hay entre ellos le permiten estirarse.",
      standard: "Un puente de hidrógeno es débil, pero un cristal tiene miles que deben romperse juntos. Las partes sueltas se despliegan primero y absorben energía, así que la seda es fuerte y elástica a la vez.",
      deeper: "Los cristales diminutos (unos pocos nanómetros) son más fuertes que los grandes, porque reparten mejor la carga. Por eso importa tanto cómo se hila la seda como de qué está hecha.",
    },
    change: "Fórmala con suavidad como película, sin alcohol ni sal de potasio.",
  },
  cyanoacrylate: {
    what: {
      simple: "El pegamento instantáneo está hecho de moléculas pequeñas. Un poquito de agua hace que se enganchen en cadenas largas.",
      standard: "El agua empieza el proceso atacando el doble enlace C=C de una molécula. Esa molécula ataca a la siguiente, y así sin parar. Miles se unen en segundos.",
      deeper: "Es una polimerización aniónica. Los grupos –CN y éster reparten la carga negativa del extremo que crece, así que basta algo tan suave como el agua para iniciarla. El ácido la frena.",
    },
    why: {
      simple: "El líquido entra en huecos diminutos y allí se vuelve sólido. Por eso agarra tan rápido.",
      standard: "El líquido fino llena las irregularidades de la superficie y se endurece como plástico. La piel siempre está húmeda, así que la pega al instante. Mucha agua lo endurece demasiado rápido y forma grumos.",
      deeper: "Las cadenas no están unidas entre sí, así que es rígido pero quebradizo, y la acetona lo disuelve. Resiste mal los golpes y el despegado.",
    },
    change: "Evita toda el agua y usa nitrógeno seco.",
  },
  "pu-moisture-cure": {
    what: {
      simple: "El agua del aire une las cadenas y suelta un poco de gas.",
      standard: "Los extremos de las cadenas llevan grupos –NCO. El agua convierte uno en amina y libera CO₂. La amina se enlaza con otro –NCO, así que dos cadenas pasan a ser una.",
      deeper: "El agua y el isocianato dan un ácido carbámico inestable que pierde CO₂. Después la amina se suma rápido a otro isocianato y forma un enlace urea.",
    },
    why: {
      simple: "Las cadenas largas y unidas, con partes blandas y duras, lo hacen gomoso.",
      standard: "Las partes blandas se estiran. Las partes de urea y uretano se atraen y sirven de anclas que lo devuelven a su forma. Las burbujas de gas pueden dejarlo esponjoso.",
      deeper: "Los segmentos duros y blandos se separan en zonas diminutas. Los puentes de hidrógeno entre segmentos duros actúan como uniones que el calor puede aflojar.",
    },
    change: "Hazlo en nitrógeno seco.",
  },
  "latex-cure": {
    what: {
      simple: "El látex son gotitas de caucho que flotan en agua. El ácido o el calcio hacen que se peguen.",
      standard: "Las gotas se mantienen separadas por las cargas negativas de su superficie. El ácido o el calcio anulan esas cargas, así que las gotas se tocan y se unen.",
      deeper: "El H⁺ o el Ca²⁺ neutralizan las proteínas y los ácidos grasos de las partículas, y así desaparece la repulsión. Esto es la coagulación. No se forman enlaces covalentes nuevos entre las cadenas.",
    },
    why: {
      simple: "Las cadenas largas están enredadas como espaguetis. Se estiran y casi vuelven a su sitio.",
      standard: "Las cadenas de caucho están enrolladas. Al tirar se enderezan, y al soltar se enrollan otra vez. Sin enlaces entre cadenas, poco a poco resbalan y pierde la forma.",
      deeper: "El caucho vuelve porque las cadenas enrolladas tienen más formas posibles (más entropía) que las rectas. Sin entrecruzamiento cede con el tiempo y se vuelve pegajoso con el calor.",
    },
    change: "Quita el ácido o el calcio.",
  },
  "latex-vulcanized": {
    what: {
      simple: "Con calor, el azufre construye puentes pequeños entre las cadenas de caucho.",
      standard: "En caliente, los anillos de azufre se abren y se enlazan a las cadenas de caucho junto a sus dobles enlaces C=C. Ahora, cadenas cortas de azufre unen dos cadenas de caucho.",
      deeper: "El óxido de zinc ayuda a formar especies activas de zinc y azufre, que aceleran el proceso y dan puentes más cortos. Los cortos resisten mejor el calor; los largos, los desgarros.",
    },
    why: {
      simple: "Los puentes impiden que las cadenas resbalen, así que siempre vuelve a su forma.",
      standard: "Las cadenas aún pueden estirarse, pero los puentes las devuelven a su lugar. Así el látex pegajoso se convierte en el caucho resistente de los neumáticos.",
      deeper: "Pocos puentes dan un caucho blando y elástico. Muchos lo hacen duro y quebradizo, como la ebonita. La red es covalente, así que no se puede fundir y volver a moldear.",
    },
    change: "Quita el azufre.",
  },
  "protease-digestion": {
    what: {
      simple: "Esta enzima es como unas tijeras diminutas. Corta las cadenas de proteína en trozos cortos.",
      standard: "Una proteasa usa agua para romper los enlaces peptídicos que mantienen unida una cadena de proteína. Una sola enzima puede hacer un corte tras otro.",
      deeper: "La tripsina y la proteinasa K usan una serina, y la papaína una cisteína, para atacar el enlace peptídico. La tripsina corta después de lisina y arginina; la proteinasa K elige mucho menos.",
    },
    why: {
      simple: "Los trozos cortos no pueden sostener una red, así que queda débil y líquido.",
      standard: "Un gel necesita cadenas lo bastante largas para llegar de una unión a la siguiente. Si se cortan, la red se deshace aunque las uniones sigan bien.",
      deeper: "La resistencia cae de golpe cuando la mayoría de las cadenas son más cortas que la distancia entre uniones. La enzima también puede cortar otras enzimas de la mezcla, incluso a sí misma.",
    },
    change: "Quita la enzima que corta.",
  },
  "sodium-water": {
    what: {
      simple: "El metal da electrones al agua. Eso produce gas hidrógeno y mucho calor, y el gas puede arder. Nunca lo hagas de verdad.",
      standard: "Los electrones externos del metal están poco sujetos. El agua los toma y quedan iones de metal, hidróxido (OH⁻) y gas hidrógeno. El calor puede encender el hidrógeno.",
      deeper: "En el caso del sodio: 2 Na + 2 H₂O → 2 NaOH + H₂. Los electrones salen tan rápido que la superficie del metal queda muy cargada y revienta, lo que ayuda a explicar la explosión. El calcio reacciona con más calma.",
    },
    why: {
      simple: "Lo que queda es una base fuerte, como un desatascador. Quema la piel.",
      standard: "Los iones hidróxido hacen el líquido muy alcalino (pH alto). Atacan grasas y proteínas, así que queman la piel y los ojos.",
      deeper: "Al bajar en el grupo 1, el electrón externo está más lejos del núcleo y se pierde con más facilidad, así que el potasio y el cesio reaccionan con más violencia que el sodio.",
    },
    change: "Cambia el metal por sal de mesa, donde el sodio ya perdió su electrón.",
  },
  "violent-mix": {
    what: {
      simple: "Una de estas sustancias sujeta poco sus electrones y la otra tira fuerte de ellos. Se los pasan tan rápido que todo se calienta muchísimo. Nunca lo hagas de verdad.",
      standard: "Átomos que ceden electrones con facilidad (metales, hidrógeno, combustibles) se encuentran con otros que los quieren mucho (oxígeno, cloro, flúor, azufre, peróxido). Se forman enlaces más fuertes de golpe y la energía sobrante sale como calor y luz.",
      deeper: "Es una reacción redox que libera mucha energía. El calor la acelera, y al acelerarse da más calor, así que se dispara. En un gas o un polvo fino llega a todas partes a la vez, y explota.",
    },
    why: {
      simple: "Lo que se forma puede estar caliente, ardiendo, saltando o ser venenoso, todo a la vez.",
      standard: "El calor hace hervir los líquidos y enciende lo que puede arder. Los gases que se forman ocupan mucho más sitio que antes, así que la mezcla revienta el recipiente.",
      deeper: "Los profesionales usan campanas, pantallas, frío y cantidades mínimas, y aun así hay accidentes. Esta aplicación no calcula la fuerza de la explosión.",
    },
    change: "Quita la sustancia que lo provoca.",
  },
  "hydride-gas": {
    what: {
      simple: "El metal y el ácido forman hidrógeno. Junto a arsénico, antimonio, selenio, telurio, fósforo o azufre, ese hidrógeno se pega a ellos y lo que sale es un gas mortal. Nunca lo hagas de verdad.",
      standard: "Al disolverse el metal, cada hidrógeno sale como átomo suelto antes de encontrar pareja. Un átomo suelto reacciona mucho más, así que se une al arsénico o al azufre que tiene al lado: arsina (AsH₃), estibina (SbH₃), seleniuro o telururo de hidrógeno, fosfina o sulfuro de hidrógeno.",
      deeper: "Así se buscaba el arsénico antes (ensayo de Marsh, 1836): cinc y ácido sobre la muestra, la arsina quemada y el espejo de arsénico que deja en vidrio frío, pesado. La misma reacción ha matado a gente que echó chatarra en ácido sin saber qué llevaba.",
    },
    why: {
      simple: "Unas pocas bocanadas pueden matar, y no lo olerías a tiempo.",
      standard: "La arsina destruye los glóbulos rojos y el daño se ve horas después, cuando ya cuesta tratarlo. El sulfuro de hidrógeno anula el olfato justo a las concentraciones que importan, así que parece irse mientras empeora.",
      deeper: "Los límites laborales son de unos 0,005 ppm de arsina en una jornada y 10 ppm de sulfuro de hidrógeno; una mezcla así puede superar ambos en una habitación. La app no calcula cuánto gas sale ni en cuánto se llena el cuarto.",
    },
    change: "Quita el arsénico, el antimonio, el selenio, el telurio, el fósforo o el azufre.",
  },
  "acid-curd": {
    what: {
      simple: "El ácido hace que la proteína de la leche o la soja se junte en grumos blancos y blandos. Así empieza el queso fresco.",
      standard: "Estas proteínas flotan en el agua porque sus cargas las separan. El ácido añade H⁺ y anula las cargas negativas. Cerca de pH 4,6 ya nada las separa y se agrupan.",
      deeper: "Cada proteína tiene un pH en el que sus cargas se compensan, su punto isoeléctrico: 4,6 en la caseína y 4,5 en la soja. Más abajo las cadenas quedan positivas, se repelen y se redisuelven poco a poco.",
    },
    why: {
      simple: "Los grumos no se pegan bien entre sí, así que salen cuajos y un líquido aguado, no una pieza sólida.",
      standard: "A los grumos solo los sujetan fuerzas débiles: zonas grasas y puentes de hidrógeno. Si sacas el agua y los calientas, se unen en una masa más firme.",
      deeper: "En la leche la caseína forma bolitas con fosfato de calcio dentro. El ácido también lo disuelve, y por eso estos cuajos son más blandos que los hechos con cuajo animal.",
    },
    change: "No pongas el ácido.",
  },
  "heat-gel": {
    what: {
      simple: "El calor abre las proteínas enrolladas, que se enredan y se pegan entre sí. Es lo que hace la clara de huevo en la sartén.",
      standard: "Las proteínas están plegadas en bolas. A más de unos 70 °C se abren, y partes que estaban escondidas se encuentran con las de otras cadenas y se sujetan.",
      deeper: "Al abrirse quedan libres grupos de azufre (–SH) y zonas grasas. Los –SH se intercambian con puentes S–S vecinos y forman enlaces covalentes, así que al enfriar no vuelve a ser líquido.",
    },
    why: {
      simple: "La red guarda el agua dentro, y el líquido se vuelve un sólido blando.",
      standard: "Hace falta bastante proteína, un 8 % o más, para que la red llegue de un lado a otro. Con menos solo se enturbia.",
      deeper: "Cerca del punto isoeléctrico o con mucha sal el gel es blanco y granuloso; lejos y con poca sal, claro y fino. Este modelo no distingue esos casos.",
    },
    change: "No lo calientes.",
  },
  "bicarbonate-bubbles": {
    what: {
      simple: "El ácido y el bicarbonato intercambian partes y forman gas dióxido de carbono. Eso es la efervescencia.",
      standard: "El ácido da H⁺ al bicarbonato (HCO₃⁻). Se forma ácido carbónico, que se separa en agua y gas dióxido de carbono.",
      deeper: "HCO₃⁻ + H⁺ → H₂CO₃ → H₂O + CO₂. Todos los átomos siguen ahí; lo que empuja la reacción es que el gas se va. También se enfría un poco, porque absorbe calor.",
    },
    why: {
      simple: "Las burbujas suben y revientan. En algo espeso se quedan atrapadas y dejan agujeros.",
      standard: "En un líquido fino el gas escapa. En un material espeso o que endurece queda atrapado y forma una espuma. Así suben los pasteles, y por eso las burbujas debilitan un sólido.",
      deeper: "Cada burbuja es un hueco donde se acumula la tensión, y allí empieza una grieta. El vacío antes de endurecer elimina las burbujas.",
    },
    change: "Quita el ácido.",
  },
  "bath-coagulation": {
    what: {
      simple: "El baño le saca el líquido al chorro. Lo que queda es el sólido que estaba disuelto, con forma de hilo.",
      standard: "El chorro es un polímero disuelto en un líquido. El baño es un líquido que se mezcla con ese líquido pero no disuelve el polímero. Los dos líquidos se cambian de sitio y el polímero sale como sólido.",
      deeper: "El disolvente sale del chorro y el no disolvente entra por difusión. Cuando el líquido que rodea las cadenas ya es malo para ellas, se separan: primero en la piel del chorro y luego hacia dentro. Con polímeros que solo se disuelven a cierto pH, un baño de otro pH hace lo mismo.",
    },
    why: {
      simple: "Un polímero solo sigue disuelto en un líquido que le va bien. En el líquido equivocado sus cadenas se agarran entre sí.",
      standard: "Así se hacen las fibras de viscosa, las acrílicas y las de quitosano. Al principio el hilo es débil y está lleno de líquido; estirarlo y secarlo lo hace fuerte.",
      deeper: "Un cambio rápido da una piel y un interior poroso; uno lento, un hilo más denso. El modelo no tiene cifras para eso: si la ruta no es de las habituales, muestra menos resistencia y menos confianza, y lo dice.",
    },
    change: "Viértelo en un vaso en lugar de en un baño.",
  },
  "filler-reinforcement": {
    what: {
      simple: "Partículas diminutas y fuertes se reparten por el material blando, como piedras en el hormigón. No se forma nada nuevo.",
      standard: "Esto es una mezcla, no una reacción química. Las partículas rígidas soportan parte de la carga de las cadenas más blandas que las rodean.",
      deeper: "La carga pasa de la cadena a la partícula por la superficie que comparten, así que una superficie grande y un buen contacto importan más que la fuerza de la propia partícula.",
    },
    why: {
      simple: "Un poco lo hace más fuerte. Demasiado forma grumos, y los grumos son puntos débiles.",
      standard: "Bien repartido, un pequeño porcentaje puede dar mucha rigidez. Pasado un límite, las partículas se agrupan y las grietas empiezan en esos grumos.",
      deeper: "Las partículas se atraen, y la atracción por gramo crece cuanto más pequeñas son. Mantenerlas separadas es lo difícil de cualquier nanocompuesto.",
    },
    change: "Quita el relleno.",
  },
  "metal-gas": {
    what: {
      simple: "El líquido se come el metal y produce gas hidrógeno. El hidrógeno arde con facilidad.",
      standard: "El metal da electrones al hidrógeno del líquido. El metal se disuelve como iones y el hidrógeno sale como gas H₂.",
      deeper: "Zinc en ácido: Zn + 2 H⁺ → Zn²⁺ + H₂. El magnesio hace lo mismo, más rápido. Al aluminio lo protege una fina piel de óxido. Una base fuerte disuelve esa piel: 2 Al + 2 OH⁻ + 6 H₂O → 2 Al(OH)₄⁻ + 3 H₂.",
    },
    why: {
      simple: "El metal se gasta, la mezcla se calienta y el gas puede prenderse.",
      standard: "El polvo fino tiene una superficie enorme, así que va rápido. Calor e hidrógeno juntos son peligrosos en una botella cerrada, que puede reventar.",
      deeper: "La facilidad con que un metal suelta electrones marca la rapidez: primero el magnesio, luego el aluminio, el zinc y el hierro. El cobre, la plata y el oro no los sueltan, y los ácidos débiles no los atacan.",
    },
    change: "Quita el ácido, la base fuerte o la sal ácida.",
  },
  "metal-swap": {
    what: {
      simple: "El polvo de metal y el metal de la sal se cambian el sitio. El polvo se disuelve y el otro metal sale como una capa oscura.",
      standard: "El polvo sujeta sus electrones con menos fuerza que el cobre. Se los da a los iones de cobre del líquido: el polvo se disuelve como iones y el cobre sale como metal.",
      deeper: "Zinc en sulfato de cobre: Zn + Cu²⁺ → Zn²⁺ + Cu. Libera unos 219 kJ por mol. Con cloruro de hierro(III) el hierro solo baja un paso: Zn + 2 Fe³⁺ → Zn²⁺ + 2 Fe²⁺.",
    },
    why: {
      simple: "El polvo se gasta y la mezcla se calienta.",
      standard: "El polvo fino tiene una superficie enorme, así que todo el calor sale de golpe. Una mezcla fuerte puede hervir y salpicar. En una pila, el mismo cambio da electricidad en vez de calor.",
      deeper: "La distancia entre los dos metales en la serie electroquímica marca la energía: magnesio con cobre da unos 532 kJ por mol, hierro con cobre unos 154.",
    },
    change: "Quita la sal de cobre o de hierro.",
  },
  "chalk-acid": {
    what: {
      simple: "El ácido se come la tiza y produce gas dióxido de carbono. Eso es la efervescencia.",
      standard: "La tiza es carbonato de calcio. El ácido da H⁺ al carbonato, que se separa en agua y gas dióxido de carbono. El calcio pasa al agua.",
      deeper: "CaCO₃ + 2 H⁺ → Ca²⁺ + H₂O + CO₂. La tiza casi no se disuelve en agua sola, así que es el ácido el que libera su calcio.",
    },
    why: {
      simple: "La tiza gasta el ácido, así que la mezcla queda menos ácida. El calcio libre puede unir otras cosas.",
      standard: "Mientras quede tiza, sigue gastando ácido y el pH sube hasta cerca de 6. Los iones de calcio libres pueden unir cadenas de alginato o cuajar el látex.",
      deeper: "Así se cuaja el alginato de forma pareja en los alimentos: un ácido lento libera el calcio en todas partes a la vez, sin grumos.",
    },
    change: "Quita el ácido.",
  },
  "salt-fizz": {
    what: {
      simple: "El metal de la sal atrapa parte del bicarbonato y lo vuelve sólido. El resto sale como gas dióxido de carbono. Eso es la efervescencia.",
      standard: "El bicarbonato en agua es HCO₃⁻. El metal le quita el carbonato y forma un sólido que enturbia el agua. El H⁺ que queda convierte otros HCO₃⁻ en agua y gas dióxido de carbono.",
      deeper: "Ca²⁺ + 2 HCO₃⁻ → CaCO₃ + CO₂ + H₂O. El hierro(III) solo toma el OH⁻ y así libera todo el gas: Fe³⁺ + 3 HCO₃⁻ → Fe(OH)₃ + 3 CO₂. Es tan ácido que hace lo mismo con la tiza.",
    },
    why: {
      simple: "No se añadió ácido y aun así burbujea. En una bolsa o botella cerrada el gas no tiene adónde ir, y puede reventar.",
      standard: "El sólido se hunde o enturbia la mezcla, y el gas deja burbujas que debilitan lo que cuaja. El metal gastado ya no puede unir cadenas.",
      deeper: "Un mol de gas ocupa unos 24 litros a temperatura ambiente, así que unas cucharadas de polvo llenan una bolsa grande. La cal del hervidor es el mismo sólido: allí el calor expulsa el gas.",
    },
    change: "Quita la sal del metal.",
  },
  "iron-acid": {
    what: {
      simple: "El ácido se come el hierro y produce gas hidrógeno. El hidrógeno arde con facilidad.",
      standard: "El hierro da dos electrones a los H⁺ del ácido. El hierro se disuelve como Fe²⁺ y el hidrógeno sale como gas H₂.",
      deeper: "Fe + 2 H⁺ → Fe²⁺ + H₂. El polvo fino tiene una superficie enorme, así que reacciona mucho más rápido que un clavo. Después, el aire convierte el Fe²⁺ en Fe³⁺, el del óxido.",
    },
    why: {
      simple: "El hierro se gasta, así que no puede reforzar nada. El gas deja burbujas.",
      standard: "El hierro disuelto ya no es una partícula rígida, y el gas atrapado deja huecos. Las dos cosas debilitan el material.",
      deeper: "El zinc y el magnesio reaccionarían igual. El oro y la plata no, porque sujetan sus electrones con más fuerza que el hidrógeno.",
    },
    change: "Quita el ácido.",
  },
};

export const PRODUCT_LESSONS_ES: Record<Product | "frozen", Leveled> = {
  // No es un producto: para una mezcla congelada (result.frozen).
  frozen: {
    simple: "El agua de esta mezcla es hielo. Las cadenas y todo lo demás quedan fijos en su sitio: nada puede encontrarse, reaccionar ni secarse.",
    standard: "Para reaccionar, dos moléculas deben encontrarse. Para secarse, el agua debe salir como vapor. En el hielo el agua forma una red fija que retiene lo demás entre sus cristales: todo se detiene hasta que se descongele.",
    deeper: "Congelar puede cambiar una mezcla: los cristales de hielo, al crecer, juntan las cadenas disueltas. Así el PVA puede volverse gel o el látex coagularse. La app no lo calcula y no dice qué es la mezcla al descongelarse.",
  },
  nothing: {
    simple: "Aquí nada tiene cadenas largas, así que no hay con qué construir un sólido.",
    standard: "Para hacer un material hace falta algo que forme una red, como un polímero o una proteína. Esta mezcla no lo tiene, así que sigue siendo una mezcla.",
    deeper: "Las moléculas pequeñas aún pueden cristalizar o reaccionar, pero esta aplicación no calcula el crecimiento de cristales a partir de una mezcla.",
  },
  solution: {
    simple: "Los ingredientes están repartidos en el líquido. Nada los une entre sí, así que fluye.",
    standard: "Las cadenas o los iones están rodeados de disolvente y pueden deslizarse. Sin enlaces entre ellos, sigue siendo un líquido.",
    deeper: "Con cadenas más largas y más concentración se vuelve más espeso, porque las cadenas se enredan. Solo se hace sólido si se forman enlaces o se va el disolvente.",
  },
  gel: {
    simple: "Las cadenas están unidas en una red que atrapa el líquido.",
    standard: "Un gel es casi todo líquido, sujeto por una red de cadenas unidas.",
    deeper: "Su rigidez aumenta con el número de enlaces que soportan carga en cada unidad de volumen.",
  },
  slime: {
    simple: "Las cadenas se sujetan con enlaces que se abren y se cierran sin parar.",
    standard: "Los enlaces temporales hacen que fluya al tirar despacio y se parta al tirar rápido.",
    deeper: "Su respuesta depende de cómo se compara la velocidad al tirar con lo que dura un enlace.",
  },
  fiber: {
    simple: "Las cadenas se estiraron en un hilo fino, así que muchas quedan alineadas.",
    standard: "Al irse el líquido, las cadenas se juntan. Al estirar el hilo se alinean a lo largo, y esa es la dirección en la que es fuerte.",
    deeper: "Las cadenas alineadas reparten la carga con muchas atracciones débiles. El mismo polímero es mucho más débil a lo ancho de la fibra que a lo largo.",
  },
  film: {
    simple: "El líquido se secó y dejó las cadenas juntas en una lámina fina.",
    standard: "Cuando el disolvente se evapora, las cadenas se acercan lo suficiente para atraerse y enredarse. No hacen falta enlaces químicos nuevos.",
    deeper: "Como solo la sostienen atracciones débiles, el mismo disolvente suele poder disolver la película otra vez.",
  },
  adhesive: {
    simple: "Se sujeta a sí mismo y a la superficie.",
    standard: "Un pegamento necesita dos cosas: un buen agarre a la superficie (adhesión) y suficiente fuerza interna (cohesión).",
    deeper: "La más débil de las dos decide dónde falla: en la superficie o dentro del pegamento.",
  },
  solid: {
    simple: "El calor eliminó el líquido y dejó las cadenas juntas.",
    standard: "El calor quita el disolvente y permite que las cadenas se acerquen, se atraigan y se enreden.",
    deeper: "Sin enlaces entre cadenas, suficiente calor o el disolvente adecuado pueden ablandarlo de nuevo.",
  },
  clumps: {
    simple: "Algunas partes se endurecieron o se pegaron antes de que todo se mezclara.",
    standard: "Cuando algo endurece más rápido de lo que se mezcla, o un polvo tiene poco líquido, salen grumos con material seco o suelto entre ellos.",
    deeper: "Alrededor de cada grumo se puede formar una piel de gel que impide que entre líquido. Lo deciden el orden, la velocidad y la dilución, no solo la receta.",
  },
  dangerous: {
    simple: "Esta mezcla es peligrosa. Déjala en la aplicación.",
    standard: "Esta mezcla libera calor, gas o material corrosivo peligroso. Déjala en la aplicación.",
    deeper: "Lo útil es saber por qué es peligrosa. Las notas de riesgo de abajo dicen qué se libera.",
  },
};

export const LOOKS_ES: Record<string, string> = {
  graphene: "Una lámina plana de átomos de carbono en forma de panal. Cada carbono tiene tres vecinos.",
  cnt: "Una lámina de grafeno enrollada en forma de tubo. Este es un trozo corto.",
  silica: "Cada silicio sujeta cuatro oxígenos y cada oxígeno une dos silicios. En las nanopartículas reales los enlaces son iguales, pero el patrón es irregular, como en el vidrio.",
  sulfur: "Los átomos de azufre se unen en anillos de ocho, con forma de corona.",
  zno: "Cada zinc toca cuatro oxígenos y cada oxígeno cuatro zincs.",
  "iron-powder": "Cada átomo de hierro está en el centro de un cubo de otros ocho. Cada grano de polvo contiene miles de millones.",
  "silver-np": "Átomos de plata tan juntos como pueden estar unas bolas. Una nanopartícula tiene miles.",
  "gold-np": "Átomos de oro tan juntos como pueden estar unas bolas. Una nanopartícula tiene miles.",
  "sodium-metal": "Los átomos de sodio están poco apretados y cada uno da un electrón a una nube compartida. Por eso el metal es blando.",
  cacl2: "En el sólido, cada calcio está entre seis cloruros. En agua se separan en Ca²⁺ y Cl⁻.",
  caco3: "Iones de calcio entre grupos carbonato planos. Es el mineral calcita, que hay en la tiza y las conchas.",
  fecl3: "Una capa. Cada hierro está entre seis cloruros. En agua se separa, y el hierro vuelve ácida el agua.",
  zncl2: "Cada zinc toca cuatro cloruros y cada cloruro une dos zincs. Dibujado como patrón ideal.",
  cuso4: "Un ion de cobre junto a un grupo sulfato. En el sólido esta pareja se repite y cada cobre toca varios sulfatos.",
  nacl: "Los iones de sodio y cloruro se alternan en todas las direcciones. En el sólido no existe una molécula suelta de NaCl.",
  kcl: "Los iones de potasio y cloruro se alternan en todas las direcciones, con el mismo patrón que la sal de mesa.",
  "sodium-citrate": "Un citrato con tres grupos negativos y tres iones de sodio. Los tres grupos juntos pueden envolver al calcio.",
  "sodium-hydroxide": "Un ion de sodio y un ion hidróxido. El hidróxido es lo que lo hace una base fuerte.",
  "sodium-bicarbonate": "Un ion de sodio y un ion bicarbonato. El ácido le añade H⁺ y se separa en agua y CO₂.",
  borax: "Una jaula de boro y oxígeno con dos iones de sodio. Su agua no está dibujada. En agua la jaula se abre y da iones borato.",
  "spider-silk": "Un tramo de alanina de la parte fuerte de la seda. Muchos se colocan lado a lado y se traban.",
  "silk-fibroin": "La repetición glicina–alanina–glicina–serina. Sus grupos laterales pequeños permiten que las cadenas se junten mucho.",
  collagen: "La repetición glicina–prolina–hidroxiprolina. Tres cadenas así se enrollan como una cuerda.",
  gelatin: "La misma repetición que el colágeno: glicina–prolina–hidroxiprolina. La gelatina es colágeno que se ha separado.",
  "elastin-like": "La repetición valina–prolina–glicina–valina–glicina. Es suelta y elástica.",
  casein: "La proteína de la leche lleva grupos fosfato, aquí junto a un glutamato. Sujetan el calcio de la leche.",
  "whey-protein": "Un trozo corto típico. A la glutamina del centro se puede unir la transglutaminasa.",
  "soy-protein": "Un trozo corto típico. La soja es rica en glutamina y glutamato.",
  zein: "Un trozo corto típico. La proteína del maíz es rica en leucina, que evita el agua, por eso la zeína no se disuelve en ella.",
  keratin: "Dos cadenas de proteína unidas por un puente de dos átomos de azufre. El pelo y las uñas están llenos de ellos.",
  mfp5: "Un trozo con DOPA, el anillo con dos grupos –OH. El anillo agarra las superficies y la lisina de al lado ayuda a apartar la sal.",
  transglutaminase: "Solo la parte que trabaja: una cisteína. Su grupo –SH hace el trabajo. La enzima completa tiene miles de átomos.",
  tyrosinase: "Solo la parte que trabaja: una histidina. Varias sujetan dos átomos de cobre (no dibujados), que llevan el oxígeno.",
  laccase: "Solo la parte que trabaja: histidina–cisteína–histidina. Sujeta átomos de cobre (no dibujados) que pasan electrones.",
  hrp: "Solo la parte que trabaja: una histidina. Sujeta un anillo plano llamado hemo con un átomo de hierro (no dibujado).",
  trypsin: "Solo la parte que trabaja. El grupo –OH de la serina hace el corte. La enzima completa tiene más de 3000 átomos.",
  papain: "Solo la parte que trabaja. El grupo –SH de la cisteína hace el corte. La papaína viene de la papaya.",
  "proteinase-k": "Solo la parte que trabaja. El grupo –OH de la serina hace el corte.",
  pva: "Tres repeticiones. Un grupo –OH cuelga de uno de cada dos carbonos.",
  alginate: "Una unidad de guluronato, la parte que sujeta el calcio. El grupo –COO⁻ lleva la carga negativa.",
  chitosan: "Una repetición. El grupo –NH₂ toma H⁺ en ácido y se vuelve positivo.",
  pu: "El extremo de una cadena antes de endurecer. El grupo –N=C=O es la parte que reacciona con el agua.",
  latex: "Dos repeticiones. La cadena se dobla hacia el mismo lado en cada doble enlace, y eso la mantiene enrollada.",
  nylon66: "Una repetición. Los grupos –CO–NH– atraen a los de la cadena vecina.",
  cyanoacrylate: "El pegamento antes de endurecer: moléculas pequeñas y separadas. Se unen por el doble enlace C=C.",
  pib: "Tres repeticiones. No hay grupos con carga ni –OH, así que las cadenas resbalan y sigue pegajoso.",
  cnf: "Una repetición de celulosa. Los grupos –OH se traban con la cadena vecina y la hacen rígida.",
  "hyaluronic-acid": "Una repetición, hecha de dos azúcares distintos. Los grupos –COO⁻ y –OH retienen mucha agua.",
  "graphene-oxide": "Una esquina pequeña de una lámina, con los grupos de oxígeno que le permiten mezclarse con el agua. El patrón real es aleatorio.",
};

export const PRODUCT_LOOKS_ES: Record<ProductStructureId, { name: string; look: string }> = {
  "carbon-dioxide": { name: "Dióxido de carbono", look: "El gas de las burbujas. Un carbono entre dos oxígenos, en línea recta." },
  hydrogen: { name: "Gas hidrógeno", look: "Dos átomos de hidrógeno que comparten un par de electrones. Arde con mucha facilidad." },
  "calcium-link": { name: "Enlace de calcio", look: "Un ion de calcio sujeto por grupos –COO⁻ de dos cadenas distintas. El agua también toca el calcio, pero no está dibujada." },
  "copper-link": { name: "Enlace de cobre", look: "Un ion de cobre sujeto por grupos –COO⁻ de dos cadenas distintas. Dibujado de forma sencilla." },
  "zinc-link": { name: "Enlace de zinc", look: "Un ion de zinc sujeto por grupos –COO⁻ de dos cadenas distintas. Dibujado de forma sencilla." },
  "iron-link": { name: "Enlace de hierro", look: "Un ion de hierro sujeto por grupos –COO⁻ de tres cadenas. Dibujado de forma sencilla." },
  "iron-catechol": { name: "Enlace hierro–catecol", look: "Un hierro sujeto por tres anillos de catecol, con dos oxígenos de cada uno. Es la forma por encima de pH 9,1; cerca de pH 8 el hierro sujeta dos anillos." },
  "borate-link": { name: "Puente de borato", look: "Un boro sujeta cuatro oxígenos, dos de cada cadena de PVA. El puente se abre y se cierra todo el tiempo." },
  isopeptide: { name: "Enlace nuevo entre proteínas", look: "Glutamina de una cadena (izquierda) unida a lisina de otra (derecha) mediante –CO–NH–." },
  quinone: { name: "Quinona", look: "El anillo de catecol después de que el oxígeno le quitara dos hidrógenos. Está listo para enlazarse." },
  dityrosine: { name: "Tirosinas unidas", look: "Dos anillos de tirosina, de dos cadenas, enlazados directamente." },
  "imine-bridge": { name: "Puente de glutaraldehído", look: "Lo que queda de la molécula, con un enlace C=N a una cadena en cada extremo. Los puentes reales son una mezcla." },
  "cyanoacrylate-chain": { name: "Pegamento endurecido", look: "Las moléculas pequeñas ahora son una cadena larga. Los dobles enlaces C=C han desaparecido: se convirtieron en las uniones." },
  "urea-link": { name: "Enlace urea", look: "La unión nueva entre dos cadenas, formada después de que el agua reaccionara con los extremos –NCO." },
  "sulfur-bridge": { name: "Puente de azufre", look: "Dos cadenas de caucho unidas por átomos de azufre. Los puentes reales tienen de uno a unos ocho." },
};
