import { describe, expect, test } from 'bun:test'
import { checksum, createSession, PUBLISHED_RULES, SAVE_VERSION, describeMap, generateMap, pick, qualificationGaps, record, restore, RulesError, rulesIdentity, save, SaveError, toView, validateRules, verify } from '../../resources/game/engine'
import { area, distance, DIRECTIONS, fromView, indexOf, neighbours } from '../../resources/game/engine/geometry'
import { passable } from '../../resources/game/engine/context'
import { sha256 } from '../../resources/game/engine/hash'
import { nextRandom, randomInt, seedRandom } from '../../resources/game/engine/random'
import { route } from '../../resources/game/engine/routing'
import { start } from '../../resources/game/engine/settlers'
import prototypeSave from '../fixtures/prototype-save.json'
import formatOneSave from '../fixtures/save-format-1.json'
import { anchors, building, landscape, order, place, rules, run, session, site, until } from '../fixtures/engine'

describe('rules catalog', () => {
  test('the Roman engineering profile validates and has a stable identity', () => {
    expect(validateRules(rules)).toBe(rules)
    const a = rulesIdentity(rules), b = rulesIdentity(structuredClone(rules))
    expect(a).toEqual(b)
    expect(a.digest).toMatch(/^[0-9a-f]{64}$/)
    expect(rules.buildings.find(b => b.id === 'sawmill')!.cost).toEqual({ plank: 3, stone: 4 })
  })
  test('any change to the rules changes the profile version', () => {
    // Saves name rules by id, version and digest. Changing a value without a new version would make
    // older saves fail with a message that names the version they already have.
    const pinned: Record<string, string> = { '0.40.0': 'f069788ac749a02a6e9f995637d8e6e273a5e76e1d68210a467fdab14fd0b1f2', '0.39.0': 'e7d295ee4d3e2640ee532e2f1384058b31d065b725e7488c6a5ef8e070c17afc', '0.38.0': '6b8ae8685884274f4135ba9cd2c16f469b9d5f6d30ef80b253f149d7f6a19b9a', '0.37.0': 'c8cf4eb656ea5e658617437bb79ae342ffe999bb3f3cd5fbc577a8bd6977d62a', '0.36.0': '4a45c86b238ea6a15fb820b2158c7efd16908bb3e5f42c458ba8fb131cb4273b', '0.35.0': 'bab1b64bb8895d5c997c1804a2fa9cb20819c6de4cdd54edd2fa8e2941566786', '0.34.0': '7e562026eace90499e1f1ca0861e988b3f61fac0b0efa76a386b277c055ef585', '0.33.0': '08b2597fb41994c41d833b1360b7f866d6675e937b61cee2334eb3a499be536a', '0.32.0': '4de85add058b04e4b5cc291c62a176f17dab6eabab390de56f27dd6420dffb79', '0.31.0': 'a174115645ac699d62ddad1f36d73bee5e0b28348c3a5cb13e3226ce5cce5345', '0.30.0': 'bc2eb41c427054bfb249d7945965387faae367b0d071674dc23ba84ce0621951', '0.29.0': '10d26ecec0ab3eb69681f71857961967a98acc22ebbb3999fa4a45b63014c10e', '0.28.0': '4f6c2af66ff1bd31accc8308ec583379ec2f1a01ff4075b86fd4b1d0cc3318c9', '0.27.0': 'd2505067245a8f3968f9465ec1287085507f4e38b8289ab639bc40b962c3f7f3', '0.2.0': 'a9a1cb0bd34fa08f3b498738fdae7fbc1f04173c627e7f6ee3824248678578c7', '0.3.0': '0a78e27ff86cf37e81f103b08120395ae59301bef207bb21b2c209eed1e0af72', '0.4.0': 'd6c3ceadf21aaccfd4bc23f4883bc5474d8e97935a483a4c53cdf23f33fccc52', '0.5.0': '1db4df3c6b1eab90b50195423f465abddd83ba74f48dacebf9a61650b2eaf966', '0.6.0': '48a5670c93cc10c0b4b6272ae5a9fb31771776425ab8f79998d22922347ef56d', '0.7.0': '486e089e838b662339e1438d1df889187de9a8cddf5eaa074070c5223240bb44', '0.8.0': '79d6f868c4b56d86fb54a65e739116bce25242d9d9e39225a1f871f53268de21', '0.9.0': '1ebde243c7408435be7c55df79d8f7bbf6ef37ce63fc338a25b98648b280c7e7', '0.10.0': 'ac7a5d264941b39ef94fe8f9d11613356de3c70e130617ce7d19960fc060021b', '0.11.0': 'f1ce0705bbe9a53bf880e7c1d38036404c56e1d7256517123d3dd1e38aee0e78', '0.12.0': 'd395f484d1d23bddf25979de1fde57f6850922916ab96775681b74d449ff0bc4', '0.13.0': '546d722c064d653b3e0cccb5d5dcf217aa031e3abf0928f5a7e5da17aa184931', '0.14.0': '5537795777c5e5939e49abf8c82073ae7489f8e33c26a656f8b5ab71787e9c85', '0.15.0': 'f9f2adad01804a09836577c6732a1b79e9c79ea7c02327a40b00a076117bd912', '0.16.0': 'f5a9150b31d735fb0974863a681e2518723895f70292ed3c598d052a40f34f68', '0.17.0': '2939e347b6e11f4f3a7d4ee578f6c07f3e79bdb1ab6d4e891b9144ff2f1a6189', '0.18.0': '3cf77dcb95b710d1406627898c294fb16d07f1ca37aec6be607188d44b8dd03a', '0.19.0': 'ae07f5b49e7969a9a6dcb73c8610929c2ecaa09df48e7a745fbf3140ad0345f3', '0.20.0': '8832263ce3029ca73c70088d9ce559fdf434a7ee7d8d9f48845bf7ef77046f89', '0.21.0': '4818dfb9b0a2fb4babe932bb4ce3f98f035c998f97a9bd0b0a4928fed38b20e7', '0.22.0': '0478b6c4ca53b5175c534692ca361dea982897548bbe83613333bc37b11000fe', '0.23.0': '9467f11b92fa3ee07d794be2b32ca966ea1a84374451ee18da278a5df1904ebf', '0.24.0': '5d1f87334a7a21bef4f3e7199dbf90bfefd73f2f802587d1d9f9925685e4a502', '0.25.0': '7751d7b353d02fdaac7484e73ae63b2bf6bbd26100309f249007ce63c589ed9d', '0.26.0': 'ac1decfca14477cddc81bd187185ca88dab36e8f5ba6421be7e8a895939150ea' }
    // Other civilizations' profiles are pinned by id and version.
    const pinnedFactions: Record<string, string> = { 'gold-engineering@0.19.0': 'baf9bdde63e54b137ec816c679d6c76128b44d07e989a9708a73d3eac94acbdb', 'amazon-engineering@0.24.0': 'b0b584ad5ad02a8b95b59d32b9d7451b1839adeeb9b6cba811e7e09a4044ff6a', 'asian-engineering@0.23.0': '5ccfb4496756f6c06a8f0fdd4ca9563c723961ab76d265b6000dcd448a7cfcbc', 'egyptian-engineering@0.23.0': '156fe13ad3bf3c15224784ae5b84285e2b9b790fdc11175eabb9c62456e29afb', 'gold-engineering@0.18.0': 'ea90ad65745b02353fc3b6c880419f6ae4d4ada1d1238ae111b824b70e6dc105', 'amazon-engineering@0.23.0': '9b8e5f6c7d42059b2bb888363497157982a82e8274f8578d0c7f8988978c4ada', 'gold-engineering@0.17.0': '78754bc8aab0099c6c6c6c3610b09361d2f15c1fc40447a100f78593ab04ddaa', 'amazon-engineering@0.22.0': 'ef951764c28153240760c3710bce13186ceaa5fdf3fd177076a8559f39d390d6', 'asian-engineering@0.22.0': 'f26bea3730a8063a94b61ae235443ab522935f6397e75f775803b0d8cf41803a', 'egyptian-engineering@0.22.0': 'b1dc68d6aa1a2e84581a02188f4881d484e0e03e123c922ea9393e56a2cc7cb7', 'gold-engineering@0.16.0': 'e028307620c8a0a455583c817c71cab22d7d6fcd52779b59b39c9a20f51b4b3b', 'amazon-engineering@0.21.0': '53913d2bd6b2ea885ccbceda672ecef93044d3f4c7c2d215e1c8b6214b403666', 'asian-engineering@0.21.0': '478748a74c4bbcd80b8169f0d183ad45adbc4a1147f7a9c854466411365aad61', 'egyptian-engineering@0.21.0': '8ccbd1fd5c1d83c4e99464989e16e68caf8a2b5d53bd23cfe53bd8be4708b4fa', 'gold-engineering@0.15.0': '02554e3dd22235cbe8a17379800a8b8f99a64c730447b1dbde888bb36f39a1e7', 'amazon-engineering@0.20.0': '8fb0c87807a691c3c9a1ae255f3be3daf17b6f63627086d47338dffc13e8176f', 'asian-engineering@0.20.0': '831945225c678dbf69b33ecde2ae273467fc4b5be59a206f9e603368d5bc1808', 'egyptian-engineering@0.20.0': '4c74645175d63ca1292a84f15a531036a432cb94b9792c7255e16536ab010f2a', 'gold-engineering@0.14.0': 'e5644c614e2c48f7631a8ff588fd9cd8ebd7ffc63902b1a4200db713272ed143', 'amazon-engineering@0.19.0': '4333e668470b76ae090780147d8a710d91024fbfef1c8be40ee2e154ed2ece83', 'asian-engineering@0.19.0': '3d2a226a99eb5fd0c023b2545f022b23534488272310a3b8436bc14a6c55373a', 'egyptian-engineering@0.19.0': '14492eba90ecce0002179060a890c75cdbfc232ecddf707b30b5a8c432520cbf', 'gold-engineering@0.13.0': '3794c9c208add9ad7c142f05953a8f7eb1cbb1c88174c79b941d49db4583d7e7', 'egyptian-engineering@0.18.0': '68c38c92bb49a787ebffeb03e7921cb622ffa966203ae1f1a0c9cc4142f814d7', 'asian-engineering@0.18.0': '447f549f1e71394b03b6b81687d70d1eb6a38b832e5ddd68013ac805167af313', 'amazon-engineering@0.18.0': '20728edd3435853b2076aefdd50a594e634f49293502853b91f31ae4bc44299a', 'gold-engineering@0.12.0': '8e4b21961959a4c22976d8c36bde89706fb6798b98463a0e46ea443bed674417', 'amazon-engineering@0.17.0': '4a712908d5cdbee34686b77607b0827870c038ebcef7f1640d154c56b58f9f9e', 'asian-engineering@0.17.0': '6e85835926ba1f1b45ffe39f4a9d5680f87bbb2578830f2dec86ef8388c03339', 'egyptian-engineering@0.17.0': 'e6de99339f753ddc9668821f1e0a853e1667ef62f66eb221c3e3f3217d20e739', 'gold-engineering@0.11.0': 'd42ec422512d9d46838ea0ba0ce349b61d84217ba9da9f64fb7fc40d2e71b6d6', 'amazon-engineering@0.16.0': 'bffdff1757eaa401072e9e070df14e1aba98178f295395e561f485f5997abebc', 'asian-engineering@0.16.0': '6443ebbb735a14d78dedc6102b1fc9d6becb217f3243e83b62fc05a6a328e72f', 'egyptian-engineering@0.16.0': 'c7adf0c874957f208329af0a011114acd9d2c0a919818062dfb7dc4754b0173f', 'gold-engineering@0.10.0': '1fb2c2210cc235e67e4fa42e3a564ad854456711988039e21a330cecfa73f8dd', 'amazon-engineering@0.15.0': '4f6e3f31078e8fb228c643f7570dae0dbb15905222ad53486a08a5bb6a3e9f22', 'asian-engineering@0.15.0': '40b54c3e8670587b45f84bb272cf280c4d94bcfe6a63cc3d208e7ebf654ba8ac', 'egyptian-engineering@0.15.0': '4c4c58caf4a722bce688bdcef8febbdd0e06a8155595d8fb21c816a0675d192f', 'gold-engineering@0.9.0': '30e3b420bc3414446f1518acf53fa161f181120b11b9a40ab1d6e894d664d062', 'amazon-engineering@0.14.0': '50cc3f8696fbfb5dc6e1e64513496a76cfd6f4a13ae9082bd687b05bc3f71d05', 'asian-engineering@0.14.0': '7bf6d0f98092f3b971b431823db61d2ce739623310885e9b2313b580b7e7f048', 'egyptian-engineering@0.14.0': 'a1a5e3b2da4faedeb2ebd53034a481aa9695741526ae3a65d293fadb51c83f30', 'gold-engineering@0.8.0': '2a8f3796daa413970eb930d1f2a73f97e04eebc63a79e27be83b8eb7b1946d89', 'amazon-engineering@0.13.0': '7c2f76466d7db10065013bc3ed2793e4a0b03fdd0bc27b824cd48ca9ba0afa21', 'asian-engineering@0.13.0': 'e70a6143342c6c7de5475d2a71c2d19547638559fdd0fcdfe808e725b9ba7aa2', 'egyptian-engineering@0.13.0': 'b90e219e03157b88c27265ba48d331b3ed42dff50ec7e05cc86154e96c96df1b', 'gold-engineering@0.7.0': 'a5fa6de48ae734406397e5229c4e41d9bac4a8a0c1e3b6f105d6a61c1e8d18b7', 'amazon-engineering@0.12.0': 'd4182fbd385231c287f5b3aedde2cca1a72f2505843da74c30443f9438f189d0', 'asian-engineering@0.12.0': 'c0584336950680340cf998cd1ce6757fe9b64f341b55d9412f0baa6e167d2367', 'egyptian-engineering@0.12.0': '700ef3846bdb9636285184f236111071122aebb615e85b776363ac1473c5aee5', 'gold-engineering@0.6.0': 'b97e5c9176f67acdb21262044e473c43fac5a99ccad8855065f83b53f5011bc8', 'amazon-engineering@0.11.0': 'feda78cadcbb426532921692856997d17c4dfd7c2634ac99fd9d036265392255', 'asian-engineering@0.11.0': 'b21d71dae8dd8473fc96af91c155570dd373bbc520d719f76526cc43f38332fb', 'egyptian-engineering@0.11.0': '091c3d9a125ae1f8c0e7b905562714e335a7318ff44a75150f7a28daad0396c3', 'egyptian-engineering@0.10.0': '1824a3cd2baeccf87f0fd9edd6ef66bdb33069b34b2378addf15d107a1e9cc95', 'asian-engineering@0.10.0': '107b8ac9c2bb90e4592ea04b1436eabb19b2544583c979855f7eb724d77c11dd', 'amazon-engineering@0.10.0': '615f06eb18bb51a6a53c10a7b762cd9f9e5bbd5c721378c1db5644f3c9c0b469', 'gold-engineering@0.5.0': '77a71cdc9c1b0981f1bb307cb6661611dc19b524ac52b994497c155b258a73f3', 'egyptian-engineering@0.1.0': '5c86900028fd321a44ee41714f3b8ef7b691b22581e7e1e1f15530e4d3cc6c66', 'asian-engineering@0.1.0': '5818fe0b4bc4b48acb1bd42515e88b440f6e0430e6dda39ab9cd05a896f07725', 'amazon-engineering@0.1.0': 'aab2341a0ec34b42653fca2fc53d969f01c8c9e2aea6ac873b2dd4a38f69d677', 'egyptian-engineering@0.2.0': '974fee723f91e12f92b8ebc2fbb0ff39fcba528fb754149495ee6bfc7285b15d', 'asian-engineering@0.2.0': '367f1fe65dd144a4157a2dfa256dcbe7a943cfcb72c1511488516856826adc7a', 'amazon-engineering@0.2.0': '3f8ccea74f25150d3a4c5d9c09a546b7938aa018a9ef2a8fd63cb9299a09fa0f', 'egyptian-engineering@0.3.0': '8b17afe802d451c816702ba949d11c0f95f38ebb4c5b36e154ca3a1ae376c7c2', 'asian-engineering@0.3.0': 'daa2c1bf2d8a73b2c2f74c423b60dad2ff063153e4ccaf89921909b07389719a', 'amazon-engineering@0.3.0': '1488600e1e7cad7ebb31b26128bf57e3415f3de5137a93c938fda3b51a2b273b', 'egyptian-engineering@0.4.0': '028db8268363825251adf06e4dee6d4778c27d74f526d66dfee043beb2d57e09', 'asian-engineering@0.4.0': 'e6bf503cebad87ec11f5aed2669352dafdd7e036490dbaad69322f951fab7a26', 'amazon-engineering@0.4.0': 'edf60873a8e3e8b81a40396fa27a474dd5840572e1774ab1bb732ae8f4d67eb5', 'egyptian-engineering@0.5.0': '76f835d8518d1e7b7b0d78256fe037aef4ae47d82224dd7a28a76689ad0d3ce9', 'asian-engineering@0.5.0': 'c673bb382022fdb8d7898f2a565e31831c32e21d4b48cfc2b6ab16e0a72f16d2', 'amazon-engineering@0.5.0': '0ebb3691a0e29d4f51235b9e72c4a1995b0d83ce982380ce6702a6902a53a8eb', 'egyptian-engineering@0.6.0': '91f0b754695e533e261c4fc9b40e35f5ef9f9278a46473e8ca8b4be3089defc4', 'asian-engineering@0.6.0': 'a293a6c8fde9736f92fb64d0e3f7077fb8dcd8e847238ee345a036ae526c37a9', 'amazon-engineering@0.6.0': '85dddbe00f86fc6e92cabb0418842641f033a8e3783c797a2127971f46757ed9', 'gold-engineering@0.1.0': 'fec33778dedff9528ac9093bda28e5b22b91e21b04cdaced2e364099fe4f5508', 'egyptian-engineering@0.7.0': '20e97e6461438451533994bcb063597652fa6635a3e0f7aa9f233a930a170cbf', 'asian-engineering@0.7.0': '02b6680e03d89211ed077e55181d93baee005a33963db77ff8027f5f3fd8dc9b', 'amazon-engineering@0.7.0': '7626dd3d388388b56236d0b25b4508f52f1b5c70cd597b880ebd3b8b8eece5ad', 'gold-engineering@0.2.0': '9bcae1149ffb55ed6307598295e81b0c969dc910ad4c51dc94069cf40198c459', 'egyptian-engineering@0.8.0': 'e91d2a4159146a1e9d7e024f77e0f981e3efa8d47c7eabf2efda56ddfc743df7', 'asian-engineering@0.8.0': '6f11faf88f00c3c61184eddab8ca66e24efbee52c8b1ed16d4d17a1ffcf7f124', 'amazon-engineering@0.8.0': '07a35f7fa639690423b5e15bb4c98a2686f1cb353e80256731ea0e6d10bb06aa', 'gold-engineering@0.3.0': 'a06de31ed490bb7f7607396bf9d92469fb513114541c9417da0f406c36150950', 'gold-engineering@0.4.0': '467c67571ee55516db07196a32cf607746a1f95e2bbcefe00de460be30eb1b6c', 'egyptian-engineering@0.9.0': 'a6e312ebbf1b2676b1bffb58bb1dfa243b761eab805b9e465f06c11416ecb2a9', 'asian-engineering@0.9.0': '588771bf98391ed64f2e8685a82f910a610ce520767ab2627a106ad11089e0ee', 'amazon-engineering@0.9.0': '49fec83f266c5d29cdb132e12c1de0229f0e5392b2afffc1f0cd46154d56f106' }
    for (const profile of PUBLISHED_RULES) {
      const expected = profile.id === 'roman-engineering' ? pinned[profile.version] : pinnedFactions[`${profile.id}@${profile.version}`]
      expect(rulesIdentity(profile).digest, `${profile.id} ${profile.version}`).toBe(expected!)
    }
  })
  test('rejects duplicated, dangling, contradictory and unevidenced definitions', () => {
    const broken = structuredClone(rules)
    broken.buildings.push({ ...broken.buildings[0]!, cost: { plank: 1 } })
    broken.buildings[1]!.worker = 'astronaut'
    broken.professions[0]!.tool = 'laser'
    broken.objects.push({ id: 'oak', blocks: true, amount: 1, grows: { into: 'missing', ticks: 10 } })
    delete broken.evidence['buildings.woodcutter.cost']; delete broken.evidence['buildings.woodcutter.geometry']; delete broken.evidence['buildings.woodcutter.timing']
    broken.evidence.survey = { class: 'U', source: 'x', note: 'y' }
    let problems: string[] = []
    try { validateRules(broken) }
    catch (error) { problems = (error as { problems: string[] }).problems }
    expect(problems.some(p => p.includes('defined more than once'))).toBe(true)
    expect(problems.some(p => p.includes('unknown profession astronaut'))).toBe(true)
    expect(problems.some(p => p.includes('unknown tool laser'))).toBe(true)
    expect(problems.some(p => p.includes('grows into invalid missing'))).toBe(true)
    expect(problems.some(p => p.includes('buildings.woodcutter has no evidence'))).toBe(true)
    expect(problems.some(p => p.includes('must name its owning issue'))).toBe(true)
  })
  test('an original profile cannot carry placeholders, and the engineering profile never qualifies a release', () => {
    let problems: string[] = []
    try { validateRules({ ...structuredClone(rules), fidelity: 'original' }) }
    catch (error) { expect(error).toBeInstanceOf(RulesError); problems = (error as RulesError).problems }
    expect(problems.some(p => p.startsWith('original profile cannot rely on U evidence'))).toBe(true)
    expect(problems.some(p => p.startsWith('original profile cannot rely on E evidence'))).toBe(true)
    const gaps = qualificationGaps(rules)
    expect(gaps.length).toBeGreaterThan(20)
    expect(gaps.some(g => g.startsWith('tickRate: U'))).toBe(true)
  })
})

describe('deterministic primitives', () => {
  test('sha256 matches the standard vectors', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256('a'.repeat(1000))).toBe(new Bun.CryptoHasher('sha256').update('a'.repeat(1000)).digest('hex'))
  })
  test('seeded randomness repeats exactly and rejects invalid bounds', () => {
    const a = seedRandom(42), b = seedRandom(42), c = seedRandom(43)
    const sa = Array.from({ length: 50 }, () => nextRandom(a)), sb = Array.from({ length: 50 }, () => nextRandom(b))
    expect(sa).toEqual(sb)
    expect(Array.from({ length: 50 }, () => nextRandom(c))).not.toEqual(sa)
    const counts = [0, 0, 0]
    for (let i = 0; i < 3000; i++) counts[randomInt(a, 3)]!++
    expect(Math.min(...counts)).toBeGreaterThan(850)
    expect(() => randomInt(a, 0)).toThrow()
    expect(() => seedRandom(1.5)).toThrow()
  })
  test('the lattice has six neighbours, symmetric distances and invertible projection', () => {
    const bounds = { width: 20, height: 20 }
    expect(neighbours(bounds, indexOf(bounds, 5, 5))).toHaveLength(6)
    expect(neighbours(bounds, 0)).toHaveLength(3)
    for (const [dx, dy] of DIRECTIONS) expect(distance({ x: 5, y: 5 }, { x: 5 + dx, y: 5 + dy })).toBe(1)
    expect(distance({ x: 0, y: 0 }, { x: 3, y: -2 })).toBe(5)
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 2 })).toBe(3)
    expect(area(bounds, { x: 5, y: 5 }, 1)).toHaveLength(7)
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) { const v = toView(x, y); expect(fromView(v.x, v.y)).toEqual({ x, y }) }
  })
  test('border searches preserve direction order and use row order for nearby targets', () => {
    for (const bounds of [{ width: 1, height: 5 }, { width: 6, height: 1 }, { width: 17, height: 9 }]) {
      const tiles = Array.from({ length: bounds.width * bounds.height }, (_, i) => i)
      for (const tile of tiles) {
        const x = tile % bounds.width, y = Math.floor(tile / bounds.width)
        const adjacent = DIRECTIONS.filter(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < bounds.width && y + dy < bounds.height)
        expect(neighbours(bounds, tile)).toEqual(adjacent.map(([dx, dy]) => indexOf(bounds, x + dx, y + dy)))
        for (const radius of [3, 4, 6]) {
          const nearby = tiles.filter(t => distance({ x, y }, { x: t % bounds.width, y: Math.floor(t / bounds.width) }) <= radius)
          expect(area(bounds, { x, y }, radius)).toEqual(nearby)
        }
      }
    }
  })
  test('picking round-trips across elevations', () => {
    // Slopes stay within the steepest climb settlers can walk, as on playable original terrain.
    const map = describeMap(rules, { width: 40, height: 40, base: 'grass', features: [{ kind: 'elevation', x: 20, y: 20, radius: 10, amount: 20 }, { kind: 'elevation', x: 8, y: 30, radius: 5, amount: 10 }] })
    let elevated = 0
    for (let y = 2; y < 38; y++) {
      for (let x = 2; x < 38; x++) {
        const h = map.elevation[indexOf(map, x, y)]!
        if (h) elevated++
        const v = toView(x, y, h)
        expect(pick(map, v.x, v.y)).toEqual({ x, y })
      }
    }
    expect(elevated).toBeGreaterThan(300)
  })
})

describe('routing', () => {
  test('routes around buildings and water, and reports unreachable goals within a bounded search', () => {
    const s = session()
    const ctx = s.context, map = s.state.map
    const castle = building(s, 'castle')!
    const from = indexOf(map, castle.x - 12, castle.y), to = indexOf(map, castle.x + 11, castle.y)
    const result = route(ctx, from, to)
    expect(result.ok).toBe(true)
    if (result.ok) for (const t of result.path) expect(ctx.index.buildingAt[t]).toBe(0)
    const island = describeMap(rules, { width: 48, height: 48, base: 'grass', features: [{ kind: 'terrain', id: 'water', x: 34, y: 34, radius: 6 }, { kind: 'terrain', id: 'grass', x: 34, y: 34, radius: 1 }] })
    const isolated = createSession({ rules, map: island, seed: 1, players: [{ name: 'A', civilization: 'roman', start: { x: 12, y: 12 } }] })
    const blocked = route(isolated.context, indexOf(island, 2, 45), indexOf(island, 34, 34))
    expect(blocked).toMatchObject({ ok: false, reason: 'unreachable' })
    // The search ends once every reachable tile is exhausted rather than looping.
    expect(blocked.expanded).toBeLessThanOrEqual(48 * 48)
    expect(route(isolated.context, indexOf(island, 2, 45), indexOf(island, 46, 46), { limit: 5 })).toMatchObject({ ok: false, reason: 'search-limit' })
  })
  test('settlers walk all six directions as individuals, and re-route when the world changes mid-trip', () => {
    const s = session()
    const ctx = s.context, map = s.state.map
    const walker = [...s.state.settlers.values()].find(p => p.profession === 'carrier')!
    const id = walker.id
    // Walk a hexagon: one step in each lattice direction returns to the start.
    const origin = anchors.west
    start(ctx, walker, 'test', 0, [{ op: 'go', tile: indexOf(map, origin.x, origin.y) }])
    until(s, () => !walker.program, 400)
    const seen = new Set<number>()
    for (const [dx, dy] of DIRECTIONS) {
      const goal = { x: walker.x + dx, y: walker.y + dy }
      start(ctx, walker, 'test', 0, [{ op: 'go', tile: indexOf(map, goal.x, goal.y) }])
      until(s, () => !walker.program, 100)
      expect({ x: walker.x, y: walker.y }).toEqual(goal)
      seen.add(walker.dir)
    }
    expect(seen.size).toBe(6)
    expect({ x: walker.x, y: walker.y }).toEqual(origin)
    expect(s.state.settlers.get(id)).toBe(walker)
    // Start a long walk, then block the next tiles on its path with planted trees.
    const goal = indexOf(map, anchors.south.x, anchors.south.y)
    start(ctx, walker, 'test', 0, [{ op: 'go', tile: goal }])
    s.advance(1)
    const blocked = walker.path.slice(1, 3)
    for (const t of blocked) { map.object[t] = ctx.objectIndex.get('tree')!; map.objectAmount[t] = 1 }
    s.state.navigation++
    let previous = { x: walker.x, y: walker.y }
    until(s, () => {
      // Every move is a single lattice step: no teleporting around the obstacle.
      expect(distance(previous, walker)).toBeLessThanOrEqual(1)
      previous = { x: walker.x, y: walker.y }
      return !walker.program
    }, 600)
    expect(indexOf(map, walker.x, walker.y)).toBe(goal)
    for (const t of blocked) expect(indexOf(map, walker.x, walker.y) === t).toBe(false)
  })
  test('an unreachable destination ends the walk with a diagnostic instead of retrying forever', () => {
    const s = session({ map: landscape([{ kind: 'terrain', id: 'water', x: 80, y: 80, radius: 4 }, { kind: 'terrain', id: 'grass', x: 80, y: 80, radius: 0 }]) })
    const walker = [...s.state.settlers.values()][0]!
    const before = { x: walker.x, y: walker.y }
    start(s.context, walker, 'test', 0, [{ op: 'go', tile: indexOf(s.state.map, 80, 80) }])
    s.advance(2)
    expect(walker.program).toBeNull()
    expect(walker.diagnostic).toBe('unreachable')
    expect({ x: walker.x, y: walker.y }).toEqual(before)
  })
})

describe('session commands and determinism', () => {
  const script = (s: ReturnType<typeof session>): void => {
    place(s, 'woodcutter', anchors.forest)
    place(s, 'stonecutter', anchors.granite)
    place(s, 'forester', anchors.south)
  }
  test('identical commands and seeds give identical state at every tick', () => {
    const a = session(), b = session()
    script(a); script(b)
    for (let i = 0; i < 60; i++) { a.advance(25); b.advance(25); expect(checksum(a.state)).toBe(checksum(b.state)) }
    expect(building(a, 'woodcutter')!.phase).toBe('active')
  }, 30_000)
  test('render timing does not change the simulation', () => {
    const a = session(), b = session()
    script(a); script(b)
    a.advance(1200)
    for (let i = 0; i < 1200;) { const n = 1 + (i * 7) % 13; b.advance(Math.min(n, 1200 - i)); i += n; b.view(1) }
    expect(checksum(a.state)).toBe(checksum(b.state))
  }, 30_000)
  test('commands execute in tick, player and sequence order regardless of arrival', () => {
    const a = session(), b = session()
    const commands = [
      { tick: 5, player: 1, seq: 2, type: 'build', building: 'stonecutter', ...site(a, 'stonecutter', anchors.granite) },
      { tick: 5, player: 1, seq: 1, type: 'build', building: 'woodcutter', ...site(a, 'woodcutter', anchors.forest) },
      { tick: 3, player: 1, seq: 9, type: 'settings', settings: { carrierRatio: 40 } },
    ]
    for (const c of commands) expect(a.enqueue(c)).toBeNull()
    for (const c of [...commands].reverse()) expect(b.enqueue(c)).toBeNull()
    a.advance(10); b.advance(10)
    expect(checksum(a.state)).toBe(checksum(b.state))
    expect(a.state.results.map(r => r.seq)).toEqual([9, 1, 2])
  })
  test('malformed, late, duplicate and foreign commands are refused without changing state', () => {
    const s = session()
    s.advance(10)
    const before = checksum(s.state)
    expect(s.enqueue({ tick: 2, player: 1, seq: 1, type: 'build', building: 'woodcutter', x: 15, y: 21 })?.reason).toContain('current tick')
    expect(s.enqueue({ tick: 10, player: 3, seq: 1, type: 'build' })?.ok).toBe(false)
    expect(s.enqueue({ tick: 10, player: 1, seq: 1, type: 'teleport' })?.reason).toBe('Unknown command.')
    expect(s.enqueue({ tick: 10, player: 1, seq: 1, type: 'build', building: 'x'.repeat(5000), x: 1, y: 1 })?.reason).toContain('too large')
    expect(checksum(s.state)).toBe(before)
    expect(s.enqueue({ tick: 10, player: 1, seq: 7, type: 'build', building: 'woodcutter', x: 999, y: 1 })).toBeNull()
    expect(s.enqueue({ tick: 10, player: 1, seq: 7, type: 'build', building: 'woodcutter', x: 1, y: 1 })?.reason).toContain('Duplicate')
    expect(s.enqueue({ tick: 10, player: 1, seq: 8, type: 'demolish', building: 999999 })).toBeNull()
    s.advance(1)
    expect(s.state.results.slice(-2).map(r => [r.ok, r.reason])).toEqual([[false, 'Malformed build order.'], [false, 'That building is not yours.']])
    expect(s.state.buildings.size).toBe(1)
  })
  test('disposed sessions refuse further use', () => {
    const s = session()
    s.dispose()
    expect(() => s.advance(1)).toThrow('disposed')
    expect(() => s.view(1)).toThrow('disposed')
  })
})

describe('player views', () => {
  test('foreign settlers and buildings appear only where the player currently sees', () => {
    const map = generateMap(rules, 96, 64, 4)
    for (const [x, y] of [[20, 30], [76, 30]] as const) for (const t of area(map, { x, y }, 11)) { map.terrain[t] = 0; map.object[t] = 0; map.elevation[t] = 0 }
    for (let x = 10; x < 90; x++) for (let y = 28; y < 33; y++) { const t = indexOf(map, x, y); map.terrain[t] = 0; map.object[t] = 0; map.elevation[t] = 0 }
    const s = createSession({ rules, map, seed: 9, players: [{ name: 'A', civilization: 'roman', start: { x: 20, y: 30 } }, { name: 'B', civilization: 'roman', start: { x: 76, y: 30 } }] })
    const view = s.view(1)
    expect(view.settlers.every(p => p.owner === 1)).toBe(true)
    expect(view.buildings.every(b => b.owner === 1)).toBe(true)
    expect(view.stacks.every(st => st.owner === 1)).toBe(true)
    const explored = view.explored.reduce((a, b) => a + b, 0)
    expect(explored).toBeGreaterThan(100)
    expect(view.explored[indexOf(map, 76, 30)]).toBe(0)
    expect(view.owner[indexOf(map, 76, 30)]).toBe(0)
    // A pioneer walks east until the rival castle is in sight.
    // Target open land beside the rival castle's door.
    const rival = [...s.state.buildings.values()].find(b => b.owner === 2)!
    const door = indexOf(map, rival.x + rules.buildings.find(r => r.id === 'castle')!.door[0], rival.y + rules.buildings.find(r => r.id === 'castle')!.door[1])
    const target = area(map, { x: door % map.width, y: Math.floor(door / map.width) }, 3).find(t => passable(s.context, t))!
    order(s, 'specialists', { profession: 'pioneer', x: target % map.width, y: Math.floor(target / map.width), count: 1 })
    const pioneer = [...s.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'pioneer')!
    until(s, () => { const v = s.view(1); return v.settlers.some(p => p.owner === 2) && v.buildings.some(b => b.owner === 2) }, 4000, false)
    const seen = s.view(1)
    expect(seen.settlers.some(p => p.owner === 2)).toBe(true)
    for (const foreign of seen.settlers.filter(p => p.owner === 2)) expect(foreign.diagnostic).toBeNull()
    expect(seen.buildings.find(b => b.owner === 2)!.shortage).toBeNull()
    // Without its pioneer the player loses sight again but keeps the explored map.
    if (pioneer.holding) s.context.index.settlerAt[indexOf(map, pioneer.x, pioneer.y)] = 0
    s.state.settlers.delete(pioneer.id)
    s.advance(rules.visibility.interval)
    const later = s.view(1)
    expect(later.settlers.some(p => p.owner === 2)).toBe(false)
    expect(later.explored[target]).toBe(1)
  })
})

const formatOne = formatOneSave as unknown as ReturnType<typeof save>

describe('saves and replays', () => {
  test('a mid-delivery save restores the exact state and continues identically', () => {
    const a = session()
    order(a, 'build', { building: 'woodcutter', ...site(a, 'woodcutter', anchors.forest) })
    until(a, () => [...a.state.jobs.values()].some(j => j.kind === 'deliver' && j.picked), 200)
    const envelope = save(a)
    const b = restore(JSON.parse(JSON.stringify(envelope)), rules)
    expect(checksum(b.state)).toBe(checksum(a.state))
    for (let i = 0; i < 30; i++) { a.advance(20); b.advance(20); expect(checksum(b.state)).toBe(checksum(a.state)) }
    expect(building(b, 'woodcutter')!.phase).toBe('active')
  })
  test('refuses prototype, foreign, newer, mismatched and damaged saves with specific reasons', () => {
    const s = session(), envelope = save(s)
    const code = (value: unknown): string => { try { restore(value, rules); return 'restored' } catch (error) { return error instanceof SaveError ? error.code : `other: ${(error as Error).message}` } }
    // A Riverlands prototype save captured from the retired browser prototype.
    expect(code(prototypeSave)).toBe('prototype-save')
    expect(code({ hello: 'world' })).toBe('not-a-save')
    expect(code('not json')).toBe('not-a-save')
    expect(code({ ...envelope, version: 99 })).toBe('newer-version')
    expect(code({ ...envelope, rules: { ...envelope.rules, digest: '0'.repeat(64) } })).toBe('incompatible-rules')
    expect(code({ ...envelope, checksum: 'deadbeef' })).toBe('damaged')
    const mutate = (change: (e: typeof envelope) => void): string => { const copy = structuredClone(envelope); change(copy); return code(copy) }
    expect(mutate(e => { e.state.map.layers.terrain = e.state.map.layers.terrain.slice(8) })).toBe('damaged')
    expect(mutate(e => { e.state.settlers[1]!.id = e.state.settlers[0]!.id })).toBe('damaged')
    expect(mutate(e => { e.state.settlers[0]!.x = 1e9 })).toBe('damaged')
    expect(mutate(e => { e.state.stacks[0]!.amount = -1 })).toBe('damaged')
    expect(mutate(e => { e.state.stacks[0]!.building = 123456 })).toBe('damaged')
    expect(mutate(e => { e.state.settlers[0]!.program = { kind: 'x', ref: 0, steps: Array.from({ length: 40 }, () => ({ op: 'leave' as const })), pc: 0 } })).toBe('damaged')
    expect(mutate(e => { e.state.map.width = 4096 })).toBe('damaged')
    expect(mutate(e => { e.state.players[0]!.settings.transportPriority = ['plank'] })).toBe('damaged')
    expect(mutate(e => { (e.state as { random: number[] }).random = [0, 0, 0, 0] })).toBe('damaged')
    expect(code(JSON.stringify(envelope))).toBe('restored')
  })
  test('format 1 saves are verified under their own checksum, then migrated to the current format', () => {
    // Written by the engine at 7b1cc36, before saves carried mission progress, with the frozen 0.2.0 rules.
    const restored = restore(structuredClone(formatOne), PUBLISHED_RULES)
    expect(restored.state.mission).toBeNull()
    expect(restored.state.tick).toBe(formatOne.tick)
    expect(restored.state.buildings.size).toBe(2)
    restored.advance(100)
    const current = save(restored)
    expect(current.version).toBe(SAVE_VERSION)
    expect(checksum(restore(JSON.parse(JSON.stringify(current)), PUBLISHED_RULES).state)).toBe(checksum(restored.state))
    const tampered = structuredClone(formatOne)
    tampered.state.settlers[0]!.x += 1
    expect(() => restore(tampered, PUBLISHED_RULES)).toThrow('checksum does not match')
  })
  test('replays verify across a restored runtime and report the first divergent tick', () => {
    const s = session(), recorder = record(s)
    let seq = 0
    const send = (type: string, fields: Record<string, unknown>): void => { expect(recorder.enqueue({ tick: s.state.tick, player: 1, seq: seq++, type, ...fields })).toBeNull() }
    send('build', { building: 'woodcutter', ...site(s, 'woodcutter', anchors.forest) })
    recorder.advance(120)
    send('build', { building: 'stonecutter', ...site(s, 'stonecutter', anchors.granite) })
    recorder.advance(300)
    const replay = recorder.replay()
    expect(verify(JSON.parse(JSON.stringify(replay)), rules)).toMatchObject({ ok: true, ticks: 420, checksum: checksum(s.state) })
    const changed = structuredClone(replay)
    changed.submissions[1]!.command.x = (changed.submissions[1]!.command.x as number) + 1
    const divergent = verify(changed, rules)
    expect(divergent).toMatchObject({ ok: false, reason: 'divergence', tick: 120 })
    const corrupted = structuredClone(replay)
    corrupted.checksums[250] = '00000000'
    expect(verify(corrupted, rules)).toMatchObject({ ok: false, tick: 250 })
  }, 60_000)
  test('a long mixed economy keeps goods conserved and survives saves at arbitrary ticks', () => {
    const s = session()
    place(s, 'woodcutter', anchors.forest)
    place(s, 'stonecutter', anchors.granite)
    place(s, 'forester', anchors.south)
    place(s, 'sawmill', anchors.north)
    for (let round = 0; round < 6; round++) {
      run(s, 700)
      const copy = restore(save(s), rules)
      copy.advance(97); s.advance(97)
      expect(checksum(copy.state)).toBe(checksum(s.state))
    }
    expect(s.state.ledger[1]!.produced.log ?? 0).toBeGreaterThan(0)
    expect(s.state.ledger[1]!.produced.stone ?? 0).toBeGreaterThan(0)
  }, 60_000)
})

test('saves keep the rules they were made with after the profile moves on', async () => {
  const { PUBLISHED_RULES, rulesFor } = await import('../../resources/game/engine')
  // Format 1 saves were written with the published 0.2.0 profile, which the catalog keeps frozen.
  const fixture = (await import('../fixtures/save-format-1.json')).default as unknown as { rules: { id: string, version: string, digest: string } }
  const frozen = rulesFor(fixture.rules)
  expect(frozen?.version).toBe('0.2.0')
  const restored = restore(structuredClone(fixture), PUBLISHED_RULES)
  expect(restored.rules).toBe(frozen!)
  expect(() => restore(structuredClone(fixture), [rules].filter(r => r.version !== '0.2.0'))).toThrow()
})
