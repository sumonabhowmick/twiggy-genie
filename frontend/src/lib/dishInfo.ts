// Short, general descriptions of each dish (what the dish usually is), shown on menus like food apps do.
// They describe the dish in general, not a restaurant's exact recipe. Allergens, diet and spice always come
// from the dataset, never from these texts.

const DESCRIPTIONS: Record<string, string> = {
  'Aloo Paratha': 'Whole-wheat flatbread stuffed with spiced mashed potato, griddled till golden.',
  'Bhel Puri': 'Mumbai-style puffed-rice chaat tossed with sev, onion, tomato and tangy chutneys.',
  'Butter Chicken': 'Tandoori chicken simmered in a smooth, mildly spiced tomato-butter gravy.',
  'Chettinad Chicken': 'Fiery South Indian chicken curry with roasted spices, pepper and curry leaves.',
  'Chicken Kathi Roll': 'Spiced chicken tikka wrapped in a flaky paratha with onions and chutney.',
  'Chilli Paneer': 'Indo-Chinese crispy paneer tossed with peppers, onion and a spicy soy-chilli glaze.',
  'Chocolate Brownie': 'Dense, fudgy chocolate brownie with a crackly top.',
  'Chole Bhature': 'Spicy Punjabi chickpea curry served with fluffy deep-fried bhature.',
  'Crab Masala': 'Coastal crab cooked in a thick, spicy onion-tomato masala.',
  'Dabeli': 'Kutchi street snack: sweet-spicy potato filling in a toasted bun with peanuts and sev.',
  'Dal Makhani': 'Black lentils slow-cooked overnight with butter and cream till rich and velvety.',
  'Egg Biryani': 'Fragrant basmati rice layered with masala-coated boiled eggs and whole spices.',
  'Egg Fried Rice': 'Wok-tossed rice with scrambled egg, spring onion and light soy.',
  'Fish Fry': 'Fish marinated in spices and shallow-fried till crisp on the outside.',
  'Fruit Custard': 'Chilled vanilla custard loaded with chopped seasonal fruit.',
  'Grilled Chicken Bowl': 'Grilled chicken over rice or greens with veggies and a light dressing.',
  'Gulab Jamun': 'Soft milk-solid dumplings soaked in warm cardamom-rose sugar syrup.',
  'Hyderabadi Chicken Biryani': 'Dum-cooked biryani with marinated chicken, saffron rice and fried onions.',
  'Idli Sambar': 'Steamed rice-lentil cakes served with lentil sambar and coconut chutney.',
  'Jeera Rice': 'Basmati rice tempered with cumin seeds and ghee. A classic side for curries.',
  'Kadai Paneer': 'Paneer and peppers cooked in a kadai with freshly ground coriander and chilli.',
  'Kung Pao Chicken': 'Stir-fried chicken with dried chillies and peanuts in a sweet-spicy sauce.',
  'Lemon Rice': 'South Indian rice tempered with mustard seeds, curry leaves, peanuts and lemon.',
  'Masala Dosa': 'Crispy rice crepe filled with spiced potato, served with sambar and chutney.',
  'Medu Vada': 'Crispy, fluffy lentil doughnuts served with sambar and coconut chutney.',
  'Millet Khichdi': 'Comforting one-pot millet and lentil khichdi, lightly spiced.',
  'Mutton Biryani': 'Slow-cooked biryani with tender mutton, aromatic rice and whole spices.',
  'Mysore Masala Dosa': 'Crispy dosa smeared with spicy red chutney and filled with potato masala.',
  'Paneer Biryani': 'Fragrant rice layered with spiced paneer cubes, mint and fried onions.',
  'Paneer Butter Masala': 'Soft paneer in a creamy, mildly sweet tomato-butter gravy.',
  'Paneer Tikka Salad': 'Tandoor-grilled paneer tikka on crunchy greens with mint dressing.',
  'Pani Puri': 'Crisp puris filled with potato and chickpeas, dunked in tangy spiced water.',
  'Pav Bhaji': 'Buttery mashed vegetable bhaji served with toasted pav, onion and lemon.',
  'Peanut Chikki': 'Crunchy peanut brittle made with jaggery.',
  'Prawn Curry': 'Prawns simmered in a spiced coastal-style curry.',
  'Quinoa Salad': 'Protein-packed quinoa tossed with fresh vegetables, herbs and lemon.',
  'Rasmalai': 'Soft chenna discs soaked in chilled saffron-cardamom milk.',
  'Rava Upma': 'Savoury semolina cooked with mustard seeds, curry leaves and vegetables.',
  'Rogan Josh': 'Kashmiri curry of tender meat in a rich, aromatic red gravy.',
  'Schezwan Fried Rice': 'Wok-tossed rice in a bold, spicy Schezwan sauce with vegetables.',
  'Sprouts Chaat': 'Healthy chaat of sprouted moong with onion, tomato, lemon and masala.',
  'Vada Pav': "Mumbai's favourite: spiced potato fritter in a pav with garlic and green chutneys.",
  'Veg Dum Biryani': 'Dum-cooked biryani with mixed vegetables, saffron and fragrant basmati.',
  'Veg Hakka Noodles': 'Wok-tossed noodles with crunchy vegetables and soy.',
  'Veg Manchurian': 'Crispy vegetable balls in a tangy, spicy Indo-Chinese sauce.',
  'Veg Thali': 'A complete meal platter of dal, sabzi, rice, roti and accompaniments.',
}

const VARIANTS: Record<string, string> = {
  Combo: 'Combo: a meal pack with the sides listed, at the same price shown.',
  Large: 'Large: a bigger portion of this dish.',
  Regular: 'Regular: the standard portion.',
  Special: "Special: the restaurant's special preparation of this dish.",
  Coastal: 'Coastal: a coastal-style preparation.',
}

// What a "(Combo)" includes, decided by Twiggy per cuisine (the dataset doesn't list combo contents).
// Only allergen-free basics are used, so the dish's listed allergens still describe the whole combo and the
// diet/allergy guardrails stay accurate. Prices are never changed.
const COMBO_SIDES: Record<string, string[]> = {
  'North Indian': ['Onion & lemon', 'Fresh lime soda'],
  'South Indian': ['Cucumber salad', 'Fresh lime soda'],
  Biryani: ['Onion & lemon salad', 'Soft drink (250 ml)'],
  Chinese: ['Green salad', 'Soft drink (250 ml)'],
  'Street Food': ['Onion & lemon', 'Fresh lime soda'],
  Healthy: ['Cucumber salad', 'Mineral water'],
  Seafood: ['Onion & lemon salad', 'Fresh lime soda'],
  Desserts: ['Fresh lime soda'],
}
const DEFAULT_SIDES = ['Fresh lime soda']

function split(name: string): { base: string; variant?: string } {
  const m = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
  return m ? { base: m[1], variant: m[2] } : { base: name }
}

/** General description of a dish, what a bracketed variant like "(Combo)" means, and (with the restaurant's
 * cuisine) what a combo includes. */
export function dishInfo(name: string, cuisine?: string): { description?: string; variantNote?: string; comboIncludes?: string[] } {
  const { base, variant } = split(name)
  return {
    description: DESCRIPTIONS[base],
    variantNote: variant ? VARIANTS[variant] : undefined,
    comboIncludes: variant === 'Combo' ? [base, ...(COMBO_SIDES[cuisine ?? ''] ?? DEFAULT_SIDES)] : undefined,
  }
}
