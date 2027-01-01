import type { Conditions, Product } from "../bench/types";
import type { ProductStructureId } from "./structures";

/** The same idea at three depths. Simple is always shown; standard and deeper open with "Go deeper". */
export interface Leveled {
  simple: string;
  standard: string;
  deeper: string;
}

export interface LessonText {
  what: Leveled;
  why: Leveled;
  /** One change to try, written as an instruction. */
  change: string;
}

export type LessonId =
  | "alginate-calcium" | "alginate-fe-zn" | "borax-pva" | "transglutaminase" | "phenol-oxidase"
  | "hrp-crosslinking" | "catechol-oxidation" | "catechol-iron" | "genipin-amine" | "glutaraldehyde-amine"
  | "chitosan-solubility" | "gelatin-thermogel" | "silk-beta-sheet" | "cyanoacrylate" | "pu-moisture-cure"
  | "latex-cure" | "latex-vulcanized" | "protease-digestion" | "sodium-water" | "violent-mix" | "bicarbonate-bubbles"
  | "acid-curd" | "heat-gel" | "bath-coagulation"
  | "filler-reinforcement" | "iron-acid" | "metal-gas" | "metal-swap" | "chalk-acid" | "salt-fizz" | "hydride-gas";

export interface Change {
  /** Ingredients to take out. */
  remove?: readonly string[];
  /** Put this in place of what was taken out. */
  swapFor?: string;
  conditions?: Partial<Conditions>;
}

export const LESSON_CHANGES: Record<LessonId, Change> = {
  "alginate-calcium": { remove: ["cacl2", "caco3"] },
  "alginate-fe-zn": { remove: ["fecl3", "zncl2", "cuso4"] },
  "borax-pva": { remove: ["borax"] },
  transglutaminase: { conditions: { tempC: 90 } },
  "phenol-oxidase": { remove: ["tyrosinase", "laccase"] },
  "hrp-crosslinking": { remove: ["hydrogen-peroxide"] },
  "catechol-oxidation": { conditions: { atmosphere: "nitrogen" } },
  "catechol-iron": { remove: ["fecl3"] },
  "genipin-amine": { remove: ["genipin"] },
  "glutaraldehyde-amine": { remove: ["glutaraldehyde"] },
  "chitosan-solubility": { remove: ["alginate", "sodium-citrate"] },
  "gelatin-thermogel": { conditions: { tempC: 45 } },
  "silk-beta-sheet": { remove: ["ethanol", "methanol", "kcl"], conditions: { mixRpm: 100, forming: "cast-film" } },
  cyanoacrylate: { remove: ["water", "acetic-acid", "formic-acid"], conditions: { atmosphere: "nitrogen", humidityPct: 0 } },
  "pu-moisture-cure": { conditions: { atmosphere: "nitrogen" } },
  "latex-cure": { remove: ["cacl2", "caco3", "acetic-acid", "formic-acid", "citric-acid"] },
  "latex-vulcanized": { remove: ["sulfur"] },
  "protease-digestion": { remove: ["trypsin", "papain", "proteinase-k"] },
  "sodium-water": { swapFor: "nacl" },
  // Which one goes depends on the mix: see changedExperiment.
  "violent-mix": {},
  "acid-curd": { remove: ["acetic-acid", "formic-acid", "citric-acid"] },
  "heat-gel": { conditions: { tempC: 25 } },
  "bath-coagulation": { conditions: { forming: "beaker" } },
  "bicarbonate-bubbles": { remove: ["acetic-acid", "formic-acid", "citric-acid"] },
  "filler-reinforcement": { remove: ["graphene", "cnt", "silica", "cnf", "graphene-oxide", "gold-np", "silver-np"] },
  "iron-acid": { remove: ["acetic-acid", "formic-acid", "citric-acid"] },
  "metal-gas": { remove: ["acetic-acid", "formic-acid", "citric-acid", "sodium-hydroxide", "fecl3", "cuso4"] },
  "metal-swap": { remove: ["cuso4", "fecl3"] },
  "chalk-acid": { remove: ["acetic-acid", "formic-acid", "citric-acid"] },
  "salt-fizz": { remove: ["cacl2", "zncl2", "cuso4", "fecl3"] },
  "hydride-gas": { remove: ["element-as", "element-sb", "element-se", "element-te", "element-p", "sulfur"] },
};

export const LESSONS_EN: Record<LessonId, LessonText> = {
  "alginate-calcium": {
    what: {
      simple: "Calcium grabs two seaweed chains at once and holds them together. Do that thousands of times and the liquid turns into a gel.",
      standard: "Each calcium ion has a 2+ charge. Alginate chains carry negative –COO⁻ groups. One calcium attracts groups on two chains, so it links them together almost instantly.",
      deeper: "The stiff, buckled guluronate parts of two chains line up with calcium ions in the gaps, like eggs in an egg box. Sodium has only one charge, so it cannot hold two chains.",
    },
    why: {
      simple: "The links hold its shape. But they are held by attraction, not glued for good, so it stays soft and can tear.",
      standard: "The links make a net that traps water, so it holds its shape like a solid. The links are attractions between charges, so salt water or citrate can pull the calcium out and loosen it.",
      deeper: "More guluronate means more junctions and a stiffer, more brittle gel. The network is ionic, so it can unzip under load: strong when dried and aligned, weak when swollen with water.",
    },
    change: "Take out the calcium.",
  },
  "alginate-fe-zn": {
    what: {
      simple: "The metal ions grab the seaweed chains and tie them together, and the liquid turns into a gel.",
      standard: "Iron carries a 3+ charge, zinc and copper 2+. The –COO⁻ groups on alginate are negative, so each ion attracts groups from more than one chain and links them.",
      deeper: "Iron(III) can hold carboxylate groups from up to three chains, which makes a tighter network than zinc. Zinc bonds more weakly and less selectively than calcium.",
    },
    why: {
      simple: "Lots of small links hold the chains in place, so it keeps its shape.",
      standard: "More charge means a stronger pull, so iron makes a firmer gel than zinc. Iron also colours it brown.",
      deeper: "Light and mild reducing agents turn iron(III) into iron(II), which holds on less well. That is why iron alginate gels can be made to dissolve on demand.",
    },
    change: "Take out the metal salt.",
  },
  "borax-pva": {
    what: {
      simple: "Borax clips the long plastic chains together. The clips keep opening and closing, and that makes slime.",
      standard: "In water, borax gives borate ions. A borate ion bonds to –OH groups on two PVA chains and bridges them. The bridges break and re-form all the time.",
      deeper: "Borate, B(OH)₄⁻, condenses with pairs of neighbouring –OH groups and gives a four-bonded boron with a negative charge. This needs a pH near or above 8; in acid it turns back into boric acid and lets go.",
    },
    why: {
      simple: "Pull slowly and the clips have time to move, so it flows. Pull fast and they do not, so it snaps.",
      standard: "The links last only a moment. Slow pulling gives them time to swap partners, so it flows. Fast pulling does not, so it acts like a solid. Torn pieces join again for the same reason.",
      deeper: "This is viscoelasticity: what you see depends on whether you pull faster or slower than the lifetime of a link.",
    },
    change: "Take out the borax.",
  },
  transglutaminase: {
    what: {
      simple: "The enzyme is a tiny machine that joins protein chains to each other with strong bonds.",
      standard: "Transglutaminase joins two protein building blocks, glutamine on one chain and lysine on another. The new bond is covalent, so the two chains share electrons.",
      deeper: "A cysteine in the enzyme attacks the glutamine side chain and releases ammonia. Lysine then takes its place and forms an isopeptide bond. The enzyme comes out unchanged and starts again.",
    },
    why: {
      simple: "The new bonds do not melt, so the gel keeps its shape when it gets warm.",
      standard: "Ordinary gelatin is held by weak attractions that melt near body temperature. Covalent links do not melt, so the gel stays set. Cooks call this enzyme meat glue.",
      deeper: "Above its working temperature the enzyme loses its shape and stops. The number of links, and so the stiffness, depends on time, temperature and pH.",
    },
    change: "Heat the mix to 90 °C from the start.",
  },
  "phenol-oxidase": {
    what: {
      simple: "The enzyme uses oxygen from the air to make parts of the chains reactive. Those parts then stick to each other.",
      standard: "The enzyme takes hydrogen away from phenol or catechol rings and turns them into quinones. Quinones are eager to bond, so they join chains together.",
      deeper: "Quinones react with amines and with each other (Michael addition, Schiff bases, ring coupling). The products absorb visible light, so the mix turns brown, just like a cut apple.",
    },
    why: {
      simple: "The new bonds join the chains and also grip surfaces, so it gets stickier.",
      standard: "Some of the reactive rings bond to other chains and make it stronger. Others bond to the surface and make it stick.",
      deeper: "There is a trade-off. Catechols that are used up in links no longer grip the surface, so too much oxidation gives a stronger but less sticky glue.",
    },
    change: "Take out the enzyme.",
  },
  "hrp-crosslinking": {
    what: {
      simple: "The enzyme uses a little hydrogen peroxide to switch on parts of the protein, and those parts join up.",
      standard: "HRP uses hydrogen peroxide to pull a hydrogen off tyrosine rings. Two of these reactive rings meet and bond, which ties two chains together.",
      deeper: "The iron in the enzyme's heme group becomes a high-energy iron–oxygen form and makes two tyrosyl radicals in each cycle. Two radicals couple into dityrosine. Too much peroxide destroys the heme.",
    },
    why: {
      simple: "The new bonds make a net, so it sets in seconds.",
      standard: "The bonds are covalent, so the gel does not melt. It sets fast because each enzyme does the job many times a second.",
      deeper: "You can tune it with the peroxide: too little leaves few links, too much kills the enzyme. The best amount is in between.",
    },
    change: "Take out the hydrogen peroxide.",
  },
  "catechol-oxidation": {
    what: {
      simple: "Oxygen from the air changes parts of the glue so they can bond to almost anything. Mussels use the same trick.",
      standard: "A catechol is a ring with two –OH groups side by side. In mild base, oxygen takes away two hydrogens and leaves a quinone, which bonds easily to surfaces and to other chains.",
      deeper: "Base removes a proton first, which makes the catechol much easier to oxidise. In acid the –OH groups stay protonated and the reaction stalls. Mussels control the pH to choose the moment.",
    },
    why: {
      simple: "The two –OH groups can push water aside and hold on, so it sticks even when wet.",
      standard: "Water usually ruins glue by coating the surface first. Catechols bind strongly enough to push that water away, and the quinones then lock the layers together.",
      deeper: "Catechol sticks to the surface and quinone hardens the glue. A good glue needs both, so the amount of oxidation matters.",
    },
    change: "Do it in nitrogen, with no oxygen.",
  },
  "catechol-iron": {
    what: {
      simple: "One iron atom holds up to three of the glue's sticky arms at once, and that ties the chains together.",
      standard: "Iron(III) attracts the oxygen pairs of catechol groups. Above about pH 9.1 one iron holds three catechols, from three different chains; from pH 5.6 to 9.1 it holds two.",
      deeper: "Each catechol gives two oxygens, so three of them fill all six places around the iron. Lower pH leaves room for only one or two, and the colour shifts from red to purple to green.",
    },
    why: {
      simple: "These links can let go and grab again. So it stretches, soaks up energy and can heal.",
      standard: "The iron links are strong but not permanent. Under a pull some open first and absorb energy, then form again. That makes it tough instead of brittle.",
      deeper: "Such sacrificial bonds spread the load. A single iron–catechol link is close to the strength of a covalent bond, yet it can re-form.",
    },
    change: "Take out the iron.",
  },
  "genipin-amine": {
    what: {
      simple: "Genipin, from gardenia fruit, joins the chains slowly with bonds that stay. The mix turns blue as it works.",
      standard: "Genipin reacts with –NH₂ (amine) groups on two chains and becomes a bridge between them. The bridge is made of covalent bonds.",
      deeper: "An amine opens genipin's ring and closes it again with nitrogen inside. Other genipin units then join up. The blue pigment comes from these linked rings, and its exact structure is still being worked out.",
    },
    why: {
      simple: "The bonds do not melt or wash out, so it stays firm.",
      standard: "It takes hours, but the links are permanent. Genipin is also far less toxic than glutaraldehyde, so it is studied for medical gels.",
      deeper: "The slow reaction gives time to shape the material before it sets. Fewer amines or a lower pH means fewer bridges, because protonated amines do not react.",
    },
    change: "Take out the genipin.",
  },
  "glutaraldehyde-amine": {
    what: {
      simple: "Glutaraldehyde has two reactive ends. Each end grabs a different chain, so it ties them together.",
      standard: "Each end is an aldehyde (–CHO). It reacts with an amine (–NH₂) on a chain and releases water. With two ends, one molecule bridges two chains.",
      deeper: "The simple product is an imine (C=N). In water, glutaraldehyde also joins to itself first, so the real bridges are a mixture and are more stable than a plain imine.",
    },
    why: {
      simple: "The strong new bonds make it firm. But any glutaraldehyde left over is harmful.",
      standard: "The links are covalent, so it is strong and does not melt. The same reaction happens with the proteins in your skin and lungs, which is why it is toxic.",
      deeper: "It is used to fix samples for microscopes because it locks proteins in place. Leftover aldehyde has to be washed out before anything touches living tissue.",
    },
    change: "Take out the glutaraldehyde.",
  },
  "chitosan-solubility": {
    what: {
      simple: "Acid gives the shellfish chains a plus charge. The other ingredient has minus charges. Plus and minus pull together.",
      standard: "In weak acid, chitosan's –NH₂ groups pick up H⁺ and become –NH₃⁺. Negative groups on alginate or citrate attract them, and the chains lock together where they meet.",
      deeper: "Pairing up the chains sets free the small ions that surrounded them. That gain in entropy drives the process as much as the attraction does. It works only while both sides are charged, roughly pH 3.5 to 6.",
    },
    why: {
      simple: "There are many plus–minus pairs along each chain, so together they hold well.",
      standard: "One pair of charges is weak, but each chain has hundreds. Change the pH and one side loses its charge, so the material swells or falls apart.",
      deeper: "Salt weakens it too, because small ions screen the charges. Mixing fast gives clumps, since the complex forms before the chains can spread out.",
    },
    change: "Take out the ingredient with minus charges.",
  },
  "gelatin-thermogel": {
    what: {
      simple: "When it cools, the gelatin chains twist around each other and trap water. That is how jelly sets.",
      standard: "Warm gelatin chains float about loosely. As they cool, parts of three chains wind into a triple helix, held by hydrogen bonds. These knots join everything into one net.",
      deeper: "Glycine at every third place is small enough to fit inside the helix, and proline and hydroxyproline stiffen it. Gelatin is collagen that was taken apart, and cooling rebuilds only part of it.",
    },
    why: {
      simple: "The knots are weak. Your mouth is warm enough to undo them, so it melts.",
      standard: "Hydrogen bonds are much weaker than covalent bonds. Near 35 °C the chains shake enough to break them, so the gel melts. Cool it and it sets again.",
      deeper: "Gel strength keeps rising for hours as helices grow. Setting quickly at a low temperature gives many small junctions; setting slowly gives fewer, more stable ones.",
    },
    change: "Warm it to 45 °C.",
  },
  "silk-beta-sheet": {
    what: {
      simple: "The silk chains line up and lock side by side, like a stack of paper. That turns the liquid into solid silk.",
      standard: "Pulling the chains, or taking water away with alcohol, lets them line up side by side. Hydrogen bonds then lock them into flat sheets that stack into tiny crystals.",
      deeper: "Runs of alanine, or glycine–alanine, are small enough to pack tightly as antiparallel β-sheets. The glycine-rich parts between them stay loose and act as springs.",
    },
    why: {
      simple: "Hard little crystals make it strong. Loose parts in between let it stretch.",
      standard: "One hydrogen bond is weak, but a crystal has thousands that must break together. The loose parts unfold first and soak up energy, so silk is strong and stretchy at once.",
      deeper: "Tiny crystals (a few nanometres) are stronger than big ones, because the load is shared evenly. This is why how you spin silk matters as much as what it is made of.",
    },
    change: "Form it gently as a film, with no alcohol or potassium salt.",
  },
  cyanoacrylate: {
    what: {
      simple: "Super glue is made of small molecules. A tiny bit of water makes them snap together into long chains.",
      standard: "Water starts it off by attacking the C=C double bond of one molecule. That molecule then attacks the next, and so on. Thousands join in seconds.",
      deeper: "This is anionic polymerisation. The –CN and ester groups spread out the negative charge at the growing end, so even something as weak as water can start it. Acid slows it down.",
    },
    why: {
      simple: "Liquid flows into tiny gaps and then turns solid there. That is why it grips so fast.",
      standard: "The thin liquid fills the roughness of a surface, then hardens into plastic. Skin is always damp, so it bonds skin at once. A pool of water sets it too fast, and it clumps.",
      deeper: "The chains are not linked to each other, so it is stiff but brittle, and acetone dissolves it. It is weak against peeling and shock.",
    },
    change: "Keep all water out, and use dry nitrogen.",
  },
  "pu-moisture-cure": {
    what: {
      simple: "Water in the air joins the chains together and lets off a little gas.",
      standard: "The chain ends carry –NCO groups. Water turns one into an amine and releases CO₂. The amine bonds to another –NCO, so two chains become one.",
      deeper: "Water and isocyanate give an unstable carbamic acid, which loses CO₂. The amine then adds quickly to another isocyanate and forms a urea link.",
    },
    why: {
      simple: "Long, joined-up chains with soft and hard parts make it rubbery.",
      standard: "Soft parts of the chains stretch. The urea and urethane parts attract each other and act as anchors that pull it back. Gas bubbles can leave it foamy.",
      deeper: "Hard and soft segments separate into tiny regions. Hydrogen bonds between hard segments act as links that heat can loosen.",
    },
    change: "Do it in dry nitrogen.",
  },
  "latex-cure": {
    what: {
      simple: "Latex is tiny drops of rubber floating in water. Acid or calcium makes the drops stick together.",
      standard: "The drops are kept apart by negative charges on their surface. Acid or calcium cancels those charges, so the drops touch and merge.",
      deeper: "H⁺ or Ca²⁺ neutralises the proteins and fatty acids on the particles, which removes the repulsion. This is coagulation. No new covalent bonds form between the chains.",
    },
    why: {
      simple: "The long chains are tangled like spaghetti. They stretch, and mostly spring back.",
      standard: "Rubber chains are coiled up. Pulling straightens them, and they coil again when you let go. Without links between chains they slowly slip, so it goes out of shape.",
      deeper: "Rubber pulls back because coiled chains have more possible shapes (higher entropy) than straight ones. Without cross-links it creeps and gets sticky when warm.",
    },
    change: "Take out the acid or calcium.",
  },
  "latex-vulcanized": {
    what: {
      simple: "With heat, sulfur builds small bridges between the rubber chains.",
      standard: "Hot sulfur rings open and bond to the rubber chains next to their C=C double bonds. Short chains of sulfur atoms now bridge two rubber chains.",
      deeper: "Zinc oxide helps form active zinc–sulfur species, which speeds this up and gives shorter bridges. Short bridges resist heat better; long ones resist tearing better.",
    },
    why: {
      simple: "The bridges stop the chains slipping, so it always springs back.",
      standard: "The chains can still stretch, but the bridges pull them back to where they started. This turns sticky latex into the tough rubber used in tyres.",
      deeper: "A few bridges give a soft, elastic rubber. Many make it hard and brittle, as in ebonite. The network is covalent, so it cannot be melted and remoulded.",
    },
    change: "Take out the sulfur.",
  },
  "protease-digestion": {
    what: {
      simple: "This enzyme is like tiny scissors. It cuts protein chains into short pieces.",
      standard: "A protease uses water to break the peptide bonds that hold a protein chain together. One enzyme can make cut after cut.",
      deeper: "Trypsin and proteinase K use a serine, and papain a cysteine, to attack the peptide bond. Trypsin cuts after lysine and arginine; proteinase K is much less choosy.",
    },
    why: {
      simple: "Short pieces cannot hold a net together, so it gets weak and runny.",
      standard: "A gel needs chains long enough to reach from one link to the next. Cut them and the net falls apart, even if the links themselves are fine.",
      deeper: "Strength drops sharply once most chains are shorter than the distance between junctions. The enzyme can also cut other enzymes in the mix, including itself.",
    },
    change: "Take out the cutting enzyme.",
  },
  "sodium-water": {
    what: {
      simple: "The metal gives electrons to water. That makes hydrogen gas and a lot of heat, and the gas can catch fire. Never try this for real.",
      standard: "The metal's outer electrons are held loosely. Water takes them, which leaves metal ions, hydroxide (OH⁻) and hydrogen gas. The heat can set the hydrogen on fire.",
      deeper: "For sodium: 2 Na + 2 H₂O → 2 NaOH + H₂. Electrons leave the metal so fast that its surface becomes strongly charged and bursts apart, which helps explain the explosion. Calcium reacts more calmly.",
    },
    why: {
      simple: "What is left is a strong base, like drain cleaner. It burns skin.",
      standard: "Hydroxide ions make the liquid very alkaline (a high pH). They attack fats and proteins, so it burns skin and eyes.",
      deeper: "Going down group 1, the outer electron is further from the nucleus and easier to lose, so potassium and caesium react even more violently than sodium.",
    },
    change: "Swap the metal for table salt, where the sodium has already lost its electron.",
  },
  "violent-mix": {
    what: {
      simple: "One of these holds on to its electrons loosely, and the other pulls hard at electrons. They swap them so fast that everything gets very hot. Never try this for real.",
      standard: "Atoms that give electrons away easily (metals, hydrogen, fuels) meet atoms that want them badly (oxygen, chlorine, fluorine, sulfur, peroxide). New, stronger bonds form at once, and the energy left over comes out as heat and light.",
      deeper: "This is a redox reaction with a large drop in energy. Heat makes it go faster, and going faster makes more heat, so it runs away. In a gas or a fine powder every grain is reached at once, and it explodes.",
    },
    why: {
      simple: "What is made can be hot, burning, spraying around or poisonous, all at the same time.",
      standard: "The heat boils liquids and lights whatever can burn. Gases that form need far more room than before, so the mix bursts out of its container.",
      deeper: "Fume hoods, blast shields, cooling and tiny amounts are what professionals use, and accidents still happen. This app does not work out how strong the blast would be.",
    },
    change: "Take out the substance that sets it off.",
  },
  "hydride-gas": {
    what: {
      simple: "The metal and the acid make hydrogen. Next to arsenic, antimony, selenium, tellurium, phosphorus or sulfur, that hydrogen sticks to those instead, and what comes off is a deadly gas. Never try this for real.",
      standard: "As the metal dissolves, each hydrogen leaves as a single atom before it finds a partner. A single atom is far more willing to react, so it joins the arsenic or sulfur nearby: arsine (AsH₃), stibine (SbH₃), hydrogen selenide, hydrogen telluride, phosphine or hydrogen sulfide.",
      deeper: "This is how arsenic used to be tested for (the Marsh test, 1836): zinc and acid over a sample, the arsine burnt, and the mirror of arsenic it leaves on cold glass weighed. The same reaction has killed workers who put scrap metal into acid without knowing what was in it.",
    },
    why: {
      simple: "A few breaths of it can kill, and you would not smell enough of it in time.",
      standard: "Arsine destroys red blood cells, and the harm shows hours later, when treatment is already hard. Hydrogen sulfide deadens the nose at the strengths that matter, so it seems to go away while it is getting worse.",
      deeper: "Workplace limits are about 0.005 ppm for arsine over a working day and 10 ppm for hydrogen sulfide; a mix like this can pass both in a room. The app does not work out how much gas comes off or how fast the room fills.",
    },
    change: "Take the arsenic, antimony, selenium, tellurium, phosphorus or sulfur out.",
  },
  "acid-curd": {
    what: {
      simple: "Acid makes the protein in milk or soy clump together into soft white lumps. That is how cottage cheese starts.",
      standard: "These proteins float in water because their charges push them apart. Acid adds H⁺ and cancels the negative charges. Near pH 4.6 nothing keeps them apart, so they clump.",
      deeper: "Every protein has a pH where its plus and minus charges balance, its isoelectric point: about 4.6 for casein and 4.5 for soy. Below it the chains become positive, push each other away again and slowly redissolve.",
    },
    why: {
      simple: "Lumps do not stick together well, so you get curds and watery liquid, not one solid piece.",
      standard: "Only weak forces hold the curds: oily patches and hydrogen bonds. Press the water out and heat them, and they join into a firmer mass.",
      deeper: "Casein is held in milk as tiny balls with calcium phosphate inside. Acid dissolves that too, so acid curds are softer than those made with rennet.",
    },
    change: "Leave out the acid.",
  },
  "heat-gel": {
    what: {
      simple: "Heat makes the balled-up proteins open, tangle and stick to each other. It is what egg white does in a pan.",
      standard: "The proteins are folded into balls. Above about 70 °C they unfold, and parts that were hidden inside now meet parts of other chains and hold on to them.",
      deeper: "Unfolding frees sulfur (–SH) and oily groups. The –SH groups swap with S–S bridges on neighbours and make covalent links, so cooling does not bring the liquid back.",
    },
    why: {
      simple: "The net keeps the water inside, so the liquid becomes a soft solid.",
      standard: "It takes enough protein, about 8% or more, for the net to reach from one side to the other. With less it only turns cloudy.",
      deeper: "Close to the isoelectric point or with much salt the gel is white and grainy; far from it, with little salt, it is clear and fine-stranded. This model does not tell those apart.",
    },
    change: "Do not heat it.",
  },
  "bicarbonate-bubbles": {
    what: {
      simple: "The acid and the baking soda swap parts and make carbon dioxide gas. That is the fizz.",
      standard: "The acid gives H⁺ to bicarbonate (HCO₃⁻). That makes carbonic acid, which falls apart into water and carbon dioxide gas.",
      deeper: "HCO₃⁻ + H⁺ → H₂CO₃ → H₂O + CO₂. The atoms are all still there; the gas leaving is what pushes the reaction forward. It also cools slightly, because it takes in heat.",
    },
    why: {
      simple: "The bubbles rise and pop. In something thick, they get stuck and leave holes.",
      standard: "In a thin liquid the gas escapes. In a thick or setting material it is trapped, which gives a foam. That is how cakes rise, and why bubbles weaken a solid.",
      deeper: "Each bubble is a gap where stress builds up, so a crack starts there. Vacuum before setting removes bubbles.",
    },
    change: "Take out the acid.",
  },
  "bath-coagulation": {
    what: {
      simple: "The bath pulls the liquid out of the jet. What is left is the solid that was dissolved in it, in the shape of a thread.",
      standard: "The jet is a polymer dissolved in a liquid. The bath is a liquid that mixes with that liquid but does not dissolve the polymer. The two liquids swap places, and the polymer comes out as a solid.",
      deeper: "Solvent leaves the jet and non-solvent enters it by diffusion. Once the liquid around the chains is poor enough, they separate from it, first at the skin of the jet and then inward. For polymers that dissolve only at some pH, a bath of another pH does the same.",
    },
    why: {
      simple: "A polymer stays dissolved only in a liquid that suits it. In the wrong liquid its chains hold on to each other instead.",
      standard: "This is how viscose, acrylic and chitosan fibres are made. The thread is weak and full of liquid at first; drawing and drying make it strong.",
      deeper: "A fast swap gives a skin and a porous core, a slow one a denser thread. The model has no figures for that: where a route is not a standard one, it shows a lower strength and a lower confidence, and says so.",
    },
    change: "Pour it into a beaker instead of a bath.",
  },
  "filler-reinforcement": {
    what: {
      simple: "Tiny, strong particles are spread through the soft material, like stones in concrete. Nothing new is made.",
      standard: "This is mixing, not a chemical reaction. The stiff particles carry part of the load for the softer chains around them.",
      deeper: "Load passes from chain to particle through the surface between them, so a large surface and good contact matter more than the particle's own strength.",
    },
    why: {
      simple: "A little makes it stronger. Too much makes lumps, and lumps make weak spots.",
      standard: "Spread out well, a few per cent can add a lot of stiffness. Past a limit the particles clump, and cracks start at the clumps.",
      deeper: "Particles attract each other, and the pull per gram grows as they get smaller. Keeping them apart is the hard part of every nanocomposite.",
    },
    change: "Take out the filler.",
  },
  "metal-gas": {
    what: {
      simple: "The liquid eats into the metal and makes hydrogen gas. Hydrogen burns easily.",
      standard: "The metal gives electrons to the hydrogen in the liquid. The metal dissolves as ions, and the hydrogen leaves as H₂ gas.",
      deeper: "Zinc in acid: Zn + 2 H⁺ → Zn²⁺ + H₂. Magnesium does the same, faster. Aluminium is guarded by a thin skin of oxide. Strong base dissolves that skin: 2 Al + 2 OH⁻ + 6 H₂O → 2 Al(OH)₄⁻ + 3 H₂.",
    },
    why: {
      simple: "The metal is being used up, the mix gets hot, and the gas can catch fire.",
      standard: "Fine powder has a huge surface, so it goes fast. Heat and hydrogen together are dangerous in a closed bottle, which can burst.",
      deeper: "How eager a metal is to give electrons away sets how fast it goes: magnesium first, then aluminium, zinc and iron. Copper, silver and gold hold on to theirs, so weak acids leave them alone.",
    },
    change: "Take out the acid, the strong base or the sour salt.",
  },
  "metal-swap": {
    what: {
      simple: "The metal powder and the metal in the salt swap places. The powder dissolves, and the other metal comes out as a dark coat.",
      standard: "The powder holds its electrons more loosely than copper does. It hands them to the copper ions in the liquid: the powder dissolves as ions, and the copper comes out as metal.",
      deeper: "Zinc in copper sulfate: Zn + Cu²⁺ → Zn²⁺ + Cu. It sets free about 219 kJ per mole. With iron(III) chloride the iron only goes one step down: Zn + 2 Fe³⁺ → Zn²⁺ + 2 Fe²⁺.",
    },
    why: {
      simple: "The powder is being used up, and the mix gets hot.",
      standard: "Fine powder has a huge surface, so all the heat comes at once. A strong mix can boil and spit. In a battery the same swap gives electricity instead of heat.",
      deeper: "How far apart the two metals stand in the electrochemical series sets the energy: magnesium with copper gives about 532 kJ per mole, iron with copper about 154.",
    },
    change: "Take out the copper or iron salt.",
  },
  "chalk-acid": {
    what: {
      simple: "The acid eats the chalk and makes carbon dioxide gas. That is the fizz.",
      standard: "Chalk is calcium carbonate. The acid gives H⁺ to the carbonate, which falls apart into water and carbon dioxide gas. The calcium goes into the water.",
      deeper: "CaCO₃ + 2 H⁺ → Ca²⁺ + H₂O + CO₂. Chalk hardly dissolves in plain water, so it is the acid that sets its calcium free.",
    },
    why: {
      simple: "The chalk uses up the acid, so the mix gets less sour. The free calcium can link other things.",
      standard: "While there is chalk left, it keeps eating acid, and the pH climbs to about 6. The free calcium ions can join alginate chains or clot latex.",
      deeper: "Food makers use this to set alginate evenly: a slow acid frees the calcium everywhere at once, so there are no lumps.",
    },
    change: "Take out the acid.",
  },
  "salt-fizz": {
    what: {
      simple: "The metal in the salt grabs part of the baking soda and turns it into a solid. The rest leaves as carbon dioxide gas. That is the fizz.",
      standard: "Baking soda in water is HCO₃⁻. The metal takes the carbonate out of it as a solid that clouds the water. The H⁺ left behind turns other HCO₃⁻ into water and carbon dioxide gas.",
      deeper: "Ca²⁺ + 2 HCO₃⁻ → CaCO₃ + CO₂ + H₂O. Iron(III) takes only the OH⁻ and so frees all of the gas: Fe³⁺ + 3 HCO₃⁻ → Fe(OH)₃ + 3 CO₂. It is sour enough to do the same to chalk.",
    },
    why: {
      simple: "No acid went in, and still it fizzes. In a closed bag or bottle the gas has nowhere to go, and it can burst.",
      standard: "The solid sinks or makes the mix cloudy, and the gas leaves bubbles that weaken what sets. The metal that was used up can no longer link chains.",
      deeper: "A mole of gas fills about 24 litres at room temperature, so a few spoons of powder fill a big bag. Kettle scale is the same solid: there, heat drives the gas out.",
    },
    change: "Take out the metal salt.",
  },
  "iron-acid": {
    what: {
      simple: "The acid eats into the iron and makes hydrogen gas. Hydrogen burns easily.",
      standard: "Iron gives two electrons to H⁺ from the acid. The iron dissolves as Fe²⁺, and the hydrogen leaves as H₂ gas.",
      deeper: "Fe + 2 H⁺ → Fe²⁺ + H₂. Fine powder has a huge surface, so it reacts far faster than a nail does. Air later turns the Fe²⁺ into rusty Fe³⁺.",
    },
    why: {
      simple: "The iron is being used up, so it cannot make anything stronger. The gas leaves bubbles.",
      standard: "Dissolved iron is no longer a stiff particle, and trapped gas leaves holes. Both make the material weaker.",
      deeper: "Zinc and magnesium would react the same way. Gold and silver would not, because they hold their electrons more tightly than hydrogen does.",
    },
    change: "Take out the acid.",
  },
};

/** For a mix where no reaction in the app applies: what the result itself means. */
export const PRODUCT_LESSONS_EN: Record<Product | "frozen", Leveled> = {
  // Not a product: for a frozen mix (result.frozen). Its product is "nothing", but not for want of long chains: the water is ice.
  frozen: {
    simple: "The water in this mix is ice. The chains and everything else are locked in place, so nothing can meet, react or dry.",
    standard: "To react, two molecules must find each other. To dry, water must leave as vapour. In ice the water sits in a fixed lattice and holds the rest between its crystals, so both stop until the mix thaws.",
    deeper: "Freezing can change a mix: growing ice crystals push the dissolved chains together. That can set PVA to a gel or make latex clot. The app does not work that out, so it does not say what the mix is once thawed.",
  },
  nothing: {
    simple: "Nothing in here has long chains, so there is nothing to build a solid with.",
    standard: "To make a material you need something that can form a network, such as a polymer or a protein. This mix has none, so it stays a mixture.",
    deeper: "Small molecules can still crystallise or react, but this app does not work out crystal growth from a mix.",
  },
  solution: {
    simple: "The ingredients are spread out in the liquid. Nothing holds them to each other, so it flows.",
    standard: "The chains or ions are surrounded by solvent and can slide past each other. With no links between them, it stays a liquid.",
    deeper: "Longer chains and higher concentration make it thicker, because the chains tangle. It becomes a solid only if links form or the solvent leaves.",
  },
  gel: {
    simple: "Chains are joined into a net that traps the liquid.",
    standard: "A gel is mostly liquid, held in place by a net of linked chains.",
    deeper: "Its stiffness rises with the number of links that carry load in each unit of volume.",
  },
  slime: {
    simple: "The chains are held by links that keep opening and closing.",
    standard: "Temporary links make it flow when pulled slowly and snap when pulled fast.",
    deeper: "How it responds depends on how the pulling speed compares with the lifetime of a link.",
  },
  fiber: {
    simple: "The chains were pulled into a thin thread, so many of them line up.",
    standard: "As the liquid leaves, the chains pack close together. Drawing a thread lines them up along its length, and that is the direction it is strong in.",
    deeper: "Aligned chains share the load through many weak attractions. The same polymer is much weaker across the fibre than along it.",
  },
  film: {
    simple: "The liquid dried up and left the chains packed in a thin sheet.",
    standard: "When the solvent evaporates, the chains get close enough to attract each other and tangle. No new chemical bonds are needed.",
    deeper: "Because only weak attractions hold it, the same solvent can usually dissolve the film again.",
  },
  adhesive: {
    simple: "It holds on to itself and to the surface.",
    standard: "A glue needs two things: a good grip on the surface (adhesion) and enough strength inside itself (cohesion).",
    deeper: "The weaker of the two decides where it fails: at the surface, or through the glue.",
  },
  solid: {
    simple: "Heat drove off the liquid and left the chains packed together.",
    standard: "Heat removes solvent and lets the chains settle close together, where they attract each other and tangle.",
    deeper: "Without links between chains, enough heat or the right solvent can soften it again.",
  },
  clumps: {
    simple: "Parts of it set or stuck together before everything was mixed.",
    standard: "When something sets faster than it mixes, or a powder has too little liquid, you get lumps with dry or loose material between them.",
    deeper: "A gel skin can form around each lump and stop liquid getting in. Order of adding, speed and dilution decide this, not only the recipe.",
  },
  dangerous: {
    simple: "This mix is dangerous. Keep it in the app.",
    standard: "This mix releases dangerous heat, gas or corrosive material. Keep it in the app.",
    deeper: "Knowing why it is dangerous is the useful part. The hazard notes below say what is released.",
  },
};

/** What the learner is looking at, where the ingredient's own note does not already say. */
export const LOOKS_EN: Record<string, string> = {
  graphene: "One flat sheet of carbon atoms in a honeycomb. Every carbon has three neighbours.",
  cnt: "A sheet of graphene rolled into a tube. This is a short piece.",
  silica: "Every silicon holds four oxygens, and every oxygen joins two silicons. In real nanoparticles the links are the same but the pattern is irregular, as in glass.",
  sulfur: "Sulfur atoms join in rings of eight, shaped like a crown.",
  zno: "Every zinc touches four oxygens and every oxygen four zincs.",
  "iron-powder": "Each iron atom sits at the centre of a cube of eight others. Every grain of powder holds billions of these.",
  "silver-np": "Silver atoms packed as tightly as balls can be. A nanoparticle holds thousands of them.",
  "gold-np": "Gold atoms packed as tightly as balls can be. A nanoparticle holds thousands of them.",
  "sodium-metal": "Sodium atoms sit loosely, and each gives one electron to a shared cloud. That is why the metal is soft.",
  cacl2: "In the solid, each calcium sits between six chlorides. In water they come apart into Ca²⁺ and Cl⁻.",
  caco3: "Calcium ions between flat carbonate groups. This is the mineral calcite, found in chalk and shells.",
  fecl3: "One layer. Each iron sits between six chlorides. In water it comes apart, and the iron makes the water acidic.",
  zncl2: "Each zinc touches four chlorides, and each chloride joins two zincs. Drawn as an ideal pattern.",
  cuso4: "A copper ion next to a sulfate group. In the solid this pair repeats, and each copper touches several sulfates.",
  nacl: "Sodium and chloride ions take turns in every direction. There is no single NaCl molecule in the solid.",
  kcl: "Potassium and chloride ions take turns in every direction, the same pattern as table salt.",
  "sodium-citrate": "One citrate with three negative groups, and three sodium ions. The three groups together can wrap around calcium.",
  "sodium-hydroxide": "A sodium ion and a hydroxide ion. The hydroxide is what makes it a strong base.",
  "sodium-bicarbonate": "A sodium ion and a bicarbonate ion. Acid adds H⁺ to it, and it falls apart into water and CO₂.",
  borax: "A cage of boron and oxygen with two sodium ions. Its water is not drawn. In water the cage opens into borate ions.",
  "spider-silk": "A run of alanine from the strong part of the silk. Many of these lie side by side and lock together.",
  "silk-fibroin": "The repeat glycine–alanine–glycine–serine. Small side groups let the chains pack tightly.",
  collagen: "The repeat glycine–proline–hydroxyproline. Three chains like this wind into a rope.",
  gelatin: "The same repeat as collagen: glycine–proline–hydroxyproline. Gelatin is collagen that has come apart.",
  "elastin-like": "The repeat valine–proline–glycine–valine–glycine. It is loose and springy.",
  casein: "Milk protein carries phosphate groups, shown here next to glutamate. They hold calcium in milk.",
  "whey-protein": "A typical short piece. The glutamine in the middle is where transglutaminase can attach.",
  "soy-protein": "A typical short piece. Soy is rich in glutamine and glutamate.",
  zein: "A typical short piece. Corn protein is rich in leucine, which avoids water, so zein does not dissolve in it.",
  keratin: "Two protein chains joined by a bridge of two sulfur atoms. Hair and nails are full of these.",
  mfp5: "A piece with DOPA, the ring with two –OH groups. The ring grips surfaces, and the lysine beside it helps clear salt away.",
  transglutaminase: "Only the working part: a cysteine. Its –SH group does the job. The whole enzyme has thousands of atoms.",
  tyrosinase: "Only the working part: a histidine. Several of these hold two copper atoms (not drawn), which carry the oxygen.",
  laccase: "Only the working part: histidine–cysteine–histidine. It holds copper atoms (not drawn) that pass electrons along.",
  hrp: "Only the working part: a histidine. It holds a flat ring called heme with an iron atom (not drawn).",
  trypsin: "Only the working part. The serine's –OH group makes the cut. The whole enzyme has over 3,000 atoms.",
  papain: "Only the working part. The cysteine's –SH group makes the cut. Papain comes from papaya.",
  "proteinase-k": "Only the working part. The serine's –OH group makes the cut.",
  pva: "Three repeats. An –OH group hangs on every other carbon.",
  alginate: "One guluronate unit, the part that holds calcium. The –COO⁻ group carries the negative charge.",
  chitosan: "One repeat. The –NH₂ group picks up H⁺ in acid and becomes positive.",
  pu: "The end of a chain before it sets. The –N=C=O group is the part that reacts with water.",
  latex: "Two repeats. The chain bends the same way at each double bond, which keeps it coiled.",
  nylon66: "One repeat. The –CO–NH– groups attract those on the next chain.",
  cyanoacrylate: "The glue before it sets: small, separate molecules. The C=C double bond is where they join.",
  pib: "Three repeats. There are no charged or –OH groups, so chains slide easily and it stays tacky.",
  cnf: "One repeat of cellulose. The –OH groups lock onto the next chain and make it stiff.",
  "hyaluronic-acid": "One repeat, made of two different sugars. The –COO⁻ and –OH groups hold a lot of water.",
  "graphene-oxide": "A small corner of a sheet, with the oxygen groups that let it mix with water. The real pattern is random.",
};

export const PRODUCT_LOOKS_EN: Record<ProductStructureId, { name: string; look: string }> = {
  "carbon-dioxide": { name: "Carbon dioxide", look: "The gas in the bubbles. One carbon between two oxygens, in a straight line." },
  hydrogen: { name: "Hydrogen gas", look: "Two hydrogen atoms that share one pair of electrons. It burns very easily." },
  "calcium-link": { name: "Calcium link", look: "One calcium ion held by –COO⁻ groups from two different chains. Water also touches the calcium, but is not drawn." },
  "copper-link": { name: "Copper link", look: "One copper ion held by –COO⁻ groups from two different chains. Drawn in a simple form." },
  "zinc-link": { name: "Zinc link", look: "One zinc ion held by –COO⁻ groups from two different chains. Drawn in a simple form." },
  "iron-link": { name: "Iron link", look: "One iron ion held by –COO⁻ groups from three chains. Drawn in a simple form." },
  "iron-catechol": { name: "Iron–catechol link", look: "One iron held by three catechol rings, two oxygens from each. This is the form above about pH 9.1; near pH 8 the iron holds two rings." },
  "borate-link": { name: "Borate bridge", look: "One boron holds four oxygens, two from each PVA chain. The bridge opens and closes all the time." },
  isopeptide: { name: "New bond between proteins", look: "Glutamine from one chain (left) joined to lysine from another (right) through –CO–NH–." },
  quinone: { name: "Quinone", look: "The catechol ring after oxygen took two hydrogens. It is ready to bond." },
  dityrosine: { name: "Joined tyrosines", look: "Two tyrosine rings, from two chains, bonded directly to each other." },
  "imine-bridge": { name: "Glutaraldehyde bridge", look: "What is left of the molecule, with a C=N bond to a chain at each end. The real bridges are a mixture." },
  "cyanoacrylate-chain": { name: "Set super glue", look: "The small molecules are now one long chain. The C=C double bonds are gone; they became the links." },
  "urea-link": { name: "Urea link", look: "The new join between two chains, made after water reacted with the –NCO ends." },
  "sulfur-bridge": { name: "Sulfur bridge", look: "Two rubber chains joined by sulfur atoms. Real bridges have from one to about eight." },
};
