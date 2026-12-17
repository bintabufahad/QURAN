import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import readline from 'readline';
import { createExtractorFromData } from 'node-unrar-js';
import { getCacheDir } from './cacheDir.js';
import { isParticlePos, lookupParticleLexicon } from './particleLexicon.js';

const require = createRequire(import.meta.url);

const MORPHOLOGY_URL =
  'https://raw.githubusercontent.com/mustafa0x/quran-morphology/master/quran-morphology.txt';
const SYNTAX_URL =
  'https://raw.githubusercontent.com/kaisdukes/quranic-corpus-api/main/src/main/resources/data/syntax.txt';
const IRAB_URL =
  'https://raw.githubusercontent.com/kaisdukes/quranic-corpus-api/main/src/main/resources/data/irab.tsv';
const EQTB_RAR_URL =
  'https://raw.githubusercontent.com/NoorBayan/Quranic/main/corpus/Quranic.rar';

export interface MorphSegment {
  location: string;
  wordIndex: number;
  segmentIndex: number;
  arabic: string;
  pos: string;
  posLabel: string;
  posArabic: string;
  role: 'PREFIX' | 'STEM' | 'SUFFIX';
  root?: string;
  lemma?: string;
  fam?: string;
  features: string[];
  grammarTags: string[];
  englishDescription?: string;
  arabicDescription?: string;
  caseState?: 'NOM' | 'ACC' | 'GEN';
  mood?: 'IND' | 'SUBJ' | 'JUS';
  voice?: 'ACT' | 'PASS';
  verbForm?: string;
  aspect?: 'PERF' | 'IMPF' | 'IMPV';
  derivation?: 'ACT_PCPL' | 'PASS_PCPL' | 'VN';
  gender?: 'M' | 'F';
  number?: 'S' | 'D' | 'P';
  person?: '1' | '2' | '3';
  rawFeatures: string;
}

export interface WordMorphology {
  surah: number;
  ayah: number;
  wordIndex: number;
  location: string;
  arabicFull: string;
  segments: MorphSegment[];
  primaryPos: string;
  primaryPosLabel: string;
  root?: string;
  lemma?: string;
  corpusArabicLine?: string;
}

export interface WordDisplaySegment {
  arabic: string;
  pos: string;
  posArabic: string;
  isDet?: boolean;
}

export interface SyntaxNode {
  nodeIndex: number;
  nodeId: string;
  kind: 'word' | 'reference' | 'elided' | 'phrase';
  location?: string;
  segmentIndex?: number;
  arabic?: string;
  phonetic?: string;
  translation?: string;
  pos?: string;
  posArabic?: string;
  fam?: string;
  wordGroupId?: string;
  displaySegments?: WordDisplaySegment[];
  phraseType?: string;
  phraseLabel?: string;
  phraseArabic?: string;
  startNode?: number;
  endNode?: number;
  wordStart?: number;
  wordEnd?: number;
}

export interface SyntaxEdge {
  fromNode: number;
  toNode: number;
  tag: string;
  arabicLabel: string;
  englishLabel: string;
  description: string;
}

export type GraphDatasetSource = 'qac-gold-treebank' | 'eqtb-noorbayan';

export interface ParsedSyntaxGraph {
  graphNumber: number;
  ayahKey: string;
  source: GraphDatasetSource;
  nodes: SyntaxNode[];
  edges: SyntaxEdge[];
}

export interface IrabEntry {
  wordStart: number;
  wordEnd: number;
  text: string;
}

export const POS_INFO: Record<string, { en: string; ar: string; color: string }> = {
  N: { en: 'Noun', ar: 'اسم', color: '#0369A1' },
  PN: { en: 'Proper Noun', ar: 'اسم علم', color: '#0F6E54' },
  ADJ: { en: 'Adjective', ar: 'صفة', color: '#0D9488' },
  PRON: { en: 'Pronoun', ar: 'ضمير', color: '#7C3AED' },
  DEM: { en: 'Demonstrative', ar: 'اسم إشارة', color: '#6D28D9' },
  REL: { en: 'Relative Pronoun', ar: 'اسم موصول', color: '#6D28D9' },
  V: { en: 'Verb', ar: 'فعل', color: '#B91C1C' },
  P: { en: 'Preposition', ar: 'حرف جر', color: '#B91C1C' },
  CONJ: { en: 'Conjunction', ar: 'حرف عطف', color: '#92400E' },
  DET: { en: 'Determiner (Al-)', ar: 'أل التعريف', color: '#6B7280' },
  NEG: { en: 'Negative Particle', ar: 'حرف نفي', color: '#DC2626' },
  REM: { en: 'Resumption Particle', ar: 'حرف استئناف', color: '#78716C' },
  EMPH: { en: 'Emphatic Particle', ar: 'لام التوكيد', color: '#B45309' },
  INTG: { en: 'Interrogative', ar: 'حرف استفهام', color: '#9333EA' },
  COND: { en: 'Conditional', ar: 'أداة شرط', color: '#C2410C' },
  RES: { en: 'Restriction Particle', ar: 'أداة حصر', color: '#9333EA' },
  SUB: { en: 'Subordinating Conj.', ar: 'حرف مصدري', color: '#78716C' },
  ACC: { en: 'Inna & Sisters (حرف نصب)', ar: 'حرف نصب', color: '#B45309' },
  VOC: { en: 'Vocative Particle', ar: 'حرف نداء', color: '#0F6E54' },
  LOC: { en: 'Location Adverb', ar: 'ظرف مكان', color: '#0369A1' },
  T: { en: 'Time Adverb', ar: 'ظرف زمان', color: '#0369A1' },
  CERT: { en: 'Particle of Certainty', ar: 'حرف تحقيق', color: '#B45309' },
  FUT: { en: 'Future Particle', ar: 'حرف استقبال', color: '#B45309' },
  PRO: { en: 'Prohibition Particle', ar: 'حرف نهي', color: '#DC2626' },
  INC: { en: 'Inceptive Particle', ar: 'حرف ابتداء', color: '#78716C' },
  IMPV: { en: 'Imperative Prefix', ar: 'لام الأمر', color: '#B91C1C' },
  INL: { en: 'Quranic Initials', ar: 'حروف مقطعة', color: '#B58833' },
  SUP: { en: 'Supplemental Particle', ar: 'حرف زائد', color: '#78716C' },
  EXP: { en: 'Exceptive Particle', ar: 'أداة استثناء', color: '#9333EA' },
  RET: { en: 'Retraction Particle', ar: 'حرف إضراب', color: '#92400E' },
  EXH: { en: 'Exhortation Particle', ar: 'حرف تحضيض', color: '#B45309' },
  RSLT: { en: 'Result Particle', ar: 'رابط لجواب الشرط', color: '#78716C' },
  SUR: { en: 'Surprise Particle', ar: 'حرف فجاءة', color: '#B45309' },
  ANS: { en: 'Answer Particle', ar: 'حرف جواب', color: '#0F6E54' },
  PREV: { en: 'Preventive Particle', ar: 'كافة', color: '#78716C' },
  AVR: { en: 'Aversion Particle', ar: 'حرف ردع', color: '#DC2626' },
  CAUS: { en: 'Particle of Cause', ar: 'حرف سببية', color: '#B45309' },
  AMD: { en: 'Amendment Particle', ar: 'حرف استدراك', color: '#92400E' },
  COM: { en: 'Comitative Particle', ar: 'واو المعية', color: '#92400E' },
  EQ: { en: 'Equalization Particle', ar: 'حرف تسوية', color: '#78716C' },
  EXL: { en: 'Explanation Particle', ar: 'حرف تفصيل', color: '#78716C' },
  INT: { en: 'Interpretation Particle', ar: 'حرف تفسير', color: '#78716C' },
  CIRC: { en: 'Circumstantial Particle', ar: 'واو الحال', color: '#92400E' },
  ADDR: { en: 'Address Particle', ar: 'كاف الخطاب', color: '#78716C' },
  ATT: { en: 'Attention Particle', ar: 'حرف تنبيه', color: '#B45309' },
  DIST: { en: 'Distance Particle', ar: 'لام البعد', color: '#78716C' },
  PRP: { en: 'Particle of Purpose', ar: 'لام التعليل', color: '#B45309' },
};

export const RELATION_INFO: Record<string, { ar: string; en: string; desc: string }> = {
  subj: { ar: 'فاعل', en: 'Subject', desc: 'Doer/subject of a verbal clause (مرفوع)' },
  obj: { ar: 'مفعول به', en: 'Direct Object', desc: 'Direct object receiving the verb action (منصوب)' },
  poss: { ar: 'مضاف إليه', en: 'Possessive (Idafa)', desc: 'Noun in مجرور completing a construct phrase (idafa)' },
  gen: { ar: 'مجرور', en: 'Prepositional Object', desc: 'Noun governed in مجرور by a preposition' },
  adj: { ar: 'صفة', en: 'Adjective (Naʿt)', desc: 'Attributive adjective agreeing with modified noun' },
  conj: { ar: 'معطوف', en: 'Conjunction', desc: 'Coordinated element linked by a conjunction' },
  link: { ar: 'متعلق', en: 'Prepositional Link', desc: 'Prepositional phrase (جار ومجرور) attached to verb/noun' },
  pred: { ar: 'خبر', en: 'Predicate', desc: 'Predicate completing a noun-headed sentence (خبر مرفوع)' },
  app: { ar: 'بدل', en: 'Apposition (Badal)', desc: 'Appositive clarifying or substituting an antecedent' },
  sub: { ar: 'صلة', en: 'Subordinate / Relative', desc: 'Clause completing a relative pronoun or subordinator' },
  pass: { ar: 'نائب فاعل', en: 'Passive Subject', desc: 'Deputy subject of a passive verb (مرفوع)' },
  subjx: { ar: 'اسم', en: 'Special Subject', desc: 'Subject of inna/kana or sister particle' },
  predx: { ar: 'خبر', en: 'Special Predicate', desc: 'Predicate of inna/kana or sister particle' },
  circ: { ar: 'حال', en: 'Circumstantial (Hal)', desc: 'State/manner modifier in منصوب' },
  state: { ar: 'حال', en: 'Circumstantial (Hal)', desc: 'State/manner modifier in منصوب' },
  voc: { ar: 'منادى', en: 'Vocative', desc: 'Addressed noun after a vocative particle' },
  exp: { ar: 'مستثنى', en: 'Exceptive', desc: 'Exception governed by illa or similar' },
  cog: { ar: 'مفعول مطلق', en: 'Cognate Adverbial', desc: 'Verbal noun in منصوب emphasizing or specifying the verb' },
  spec: { ar: 'تمييز', en: 'Specification (Tamyiz)', desc: 'Noun in منصوب clarifying ambiguity' },
  prp: { ar: 'مفعول لأجله', en: 'Purpose / Reason', desc: 'Noun in منصوب stating motive/purpose' },
  fut: { ar: 'استقبال', en: 'Future Marker', desc: 'Future prefix attached to imperfect verb' },
  intg: { ar: 'استفهام', en: 'Interrogative', desc: 'Interrogative particle marking a question' },
  emph: { ar: 'توكيد', en: 'Emphasis', desc: 'Emphatic particle or corroborative element' },
  neg: { ar: 'نفي', en: 'Negation', desc: 'Negation particle governing verb or noun' },
  pro: { ar: 'نهي', en: 'Prohibition', desc: 'Prohibitive particle governing verb in مجزوم' },
  cpnd: { ar: 'مركب', en: 'Compound', desc: 'Compound lexical structure' },
  cond: { ar: 'شرط', en: 'Condition', desc: 'Protasis (condition) clause of a conditional sentence' },
  rslt: { ar: 'جواب شرط', en: 'Conditional Result', desc: 'Apodosis (result) clause of a conditional sentence' },
  imrs: { ar: 'جواب أمر', en: 'Imperative Result', desc: 'Result clause following an imperative' },
  impv: { ar: 'أمر', en: 'Imperative Marker', desc: 'Lam of command governing a verb in مجزوم' },
  cert: { ar: 'تحقيق', en: 'Certainty', desc: 'Particle of certainty (qad + perfect)' },
  ans: { ar: 'جواب', en: 'Answer', desc: 'Response/answer clause' },
  res: { ar: 'حصر', en: 'Restriction', desc: 'Restrictive relation (only/except)' },
  sur: { ar: 'فجاءة', en: 'Surprise', desc: 'Suddenness particle' },
  ret: { ar: 'إضراب', en: 'Retraction', desc: 'Retraction/correction particle (bal)' },
  exl: { ar: 'تفصيل', en: 'Explanation', desc: 'Elaboration/detailing relation' },
  prev: { ar: 'كاف', en: 'Preventive', desc: 'Preventive ma blocking government' },
  avr: { ar: 'ردع', en: 'Aversion', desc: 'Rebuke/aversion particle (kalla)' },
  inc: { ar: 'ابتداء', en: 'Inceptive', desc: 'Inceptive particle' },
  exh: { ar: 'تحضيض', en: 'Exhortation', desc: 'Urging/exhortation particle' },
  eq: { ar: 'تسوية', en: 'Equalization', desc: 'Equalization clause' },
  caus: { ar: 'سببية', en: 'Cause', desc: 'Causal particle or clause' },
  amd: { ar: 'استدراك', en: 'Amendment', desc: 'Amendment particle (lakinna / lakin)' },
  sup: { ar: 'زائد', en: 'Supplemental', desc: 'Rhetorical/supplemental particle' },
  int: { ar: 'تفسير', en: 'Interpretation', desc: 'Explanatory particle (ay / an)' },
  com: { ar: 'مفعول معه', en: 'Comitative', desc: 'Accompaniment noun after waw al-maʿiyyah' },
};

export const PHRASE_INFO: Record<string, { en: string; ar: string }> = {
  S: { en: 'Sentence', ar: 'جملة' },
  NS: { en: 'جملة اسمية', ar: 'جملة اسمية' },
  VS: { en: 'Verbal Sentence', ar: 'جملة فعلية' },
  CS: { en: 'Conditional Sentence', ar: 'جملة شرطية' },
  PP: { en: 'Prepositional Phrase', ar: 'شبه جملة' },
  SC: { en: 'Subordinate Clause', ar: 'جملة فرعية' },
};

interface CachedAyahPayload {
  ayahKey: string;
  surah: number;
  ayah: number;
  hasGoldTreebank: boolean;
  graphSource: GraphDatasetSource;
  words: WordMorphology[];
  graphs: ParsedSyntaxGraph[];
  irab: IrabEntry[];
}

interface QuranLinguisticsStore {
  ready: boolean;
  loadingPromise: Promise<void> | null;
  // Compact raw-text indices kept in memory (~19 MB total instead of ~480 MB inflated AST objects!)
  rawMorphByAyah: Map<string, string[]>;
  rawSyntaxByAyah: Map<string, string[]>;
  eqtbSentenceBlocks: string[];
  rawEqtbByAyah: Map<string, number[]>;
  eqtbHeaderIdx: Record<string, number>;
  irabByAyah: Map<string, IrabEntry[]>;
  wbwGlossByWord: Map<string, { phonetic: string; trans: string }>;
  ayahLruCache: Map<string, CachedAyahPayload>;
  goldSurahs: Set<number>;
  goldAyahCount: number;
  eqtbSurahs: Set<number>;
  eqtbAyahCount: number;
  totalMorphWords: number;
  totalMorphSegments: number;
}

const store: QuranLinguisticsStore = {
  ready: false,
  loadingPromise: null,
  rawMorphByAyah: new Map(),
  rawSyntaxByAyah: new Map(),
  eqtbSentenceBlocks: [],
  rawEqtbByAyah: new Map(),
  eqtbHeaderIdx: {},
  irabByAyah: new Map(),
  wbwGlossByWord: new Map(),
  ayahLruCache: new Map(),
  goldSurahs: new Set(),
  goldAyahCount: 0,
  eqtbSurahs: new Set(),
  eqtbAyahCount: 0,
  totalMorphWords: 0,
  totalMorphSegments: 0,
};

async function fetchToCacheFile(url: string, filename: string): Promise<string> {
  const filePath = path.join(getCacheDir(), filename);
  if (fs.existsSync(filePath)) {
    const stat = fs.statSync(filePath);
    if (stat.size > 10000) {
      return filePath;
    }
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  const text = await res.text();
  fs.writeFileSync(filePath, text, 'utf-8');
  return filePath;
}

function loadUnrarWasmBinary(): ArrayBuffer | undefined {
  const candidates: string[] = [];
  try {
    candidates.push(require.resolve('node-unrar-js/dist/js/unrar.wasm'));
  } catch {
    // Ignore resolve error in bundled environments
  }
  candidates.push(
    path.resolve(process.cwd(), 'node_modules/node-unrar-js/dist/js/unrar.wasm')
  );
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const b = fs.readFileSync(p);
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      }
    } catch {
      // Try next candidate
    }
  }
  return undefined;
}

async function ensureEqtbCsvFile(): Promise<string> {
  const cacheDir = getCacheDir();
  const csvPath = path.join(cacheDir, 'Quranic.csv');
  if (fs.existsSync(csvPath)) {
    const stat = fs.statSync(csvPath);
    if (stat.size > 10_000_000) {
      return csvPath;
    }
  }

  const rarPath = path.join(cacheDir, 'Quranic.rar');
  let rarBuffer: Buffer;
  if (fs.existsSync(rarPath) && fs.statSync(rarPath).size > 1_000_000) {
    rarBuffer = fs.readFileSync(rarPath);
  } else {
    const res = await fetch(EQTB_RAR_URL, { signal: AbortSignal.timeout(45000) });
    if (!res.ok) {
      throw new Error(`Failed to fetch EQTB archive: ${res.status}`);
    }
    const ab = await res.arrayBuffer();
    rarBuffer = Buffer.from(ab);
    fs.writeFileSync(rarPath, rarBuffer);
  }

  const arrayBuffer: ArrayBuffer = Uint8Array.from(rarBuffer).buffer;
  const wasmBinary = loadUnrarWasmBinary();
  const extractor = await createExtractorFromData({
    ...(wasmBinary ? { wasmBinary } : {}),
    data: arrayBuffer,
  });
  const extracted = extractor.extract({ files: ['Quranic.csv'] });
  const extractedFiles = [...extracted.files];
  const fileEntry = extractedFiles.find((f) => f.fileHeader.name.endsWith('Quranic.csv'));
  if (!fileEntry || !fileEntry.extraction) {
    throw new Error('Quranic.csv not found inside EQTB archive');
  }

  // Stream UTF-16LE -> UTF-8 in 1 MB chunks (even byte count) to avoid giant string heap spike
  const rawBuf = Buffer.from(
    fileEntry.extraction.buffer,
    fileEntry.extraction.byteOffset,
    fileEntry.extraction.byteLength
  );
  const tmpPath = `${csvPath}.tmp`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    const chunkSize = 1024 * 1024; // multiple of 2 for UTF-16LE
    for (let offset = 0; offset < rawBuf.length; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, rawBuf.length);
      const utf8Chunk = rawBuf.subarray(offset, end).toString('utf16le');
      fs.writeSync(fd, utf8Chunk, undefined, 'utf-8');
    }
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, csvPath);
  return csvPath;
}

function parseMorphFeatures(tag: string, raw: string): {
  pos: string;
  role: 'PREFIX' | 'STEM' | 'SUFFIX';
  root?: string;
  lemma?: string;
  fam?: string;
  grammarTags: string[];
  englishDescription: string;
  caseState?: 'NOM' | 'ACC' | 'GEN';
  mood?: 'IND' | 'SUBJ' | 'JUS';
  voice?: 'ACT' | 'PASS';
  verbForm?: string;
  aspect?: 'PERF' | 'IMPF' | 'IMPV';
  derivation?: 'ACT_PCPL' | 'PASS_PCPL' | 'VN';
  gender?: 'M' | 'F';
  number?: 'S' | 'D' | 'P';
  person?: '1' | '2' | '3';
  rawFeatures: string;
} {
  const parts = raw.split('|').filter(Boolean);
  let role: 'PREFIX' | 'STEM' | 'SUFFIX' = 'STEM';
  let pos = tag;
  let root: string | undefined;
  let lemma: string | undefined;
  let fam: string | undefined;
  const grammarTags: string[] = [];
  let caseState: 'NOM' | 'ACC' | 'GEN' | undefined;
  let mood: 'IND' | 'SUBJ' | 'JUS' | undefined;
  let voice: 'ACT' | 'PASS' | undefined;
  let verbForm: string | undefined;
  let gender: 'M' | 'F' | undefined;
  let number: 'S' | 'D' | 'P' | undefined;
  let person: '1' | '2' | '3' | undefined;
  let aspect: 'PERF' | 'IMPF' | 'IMPV' | undefined;
  let derivation: 'ACT_PCPL' | 'PASS_PCPL' | 'VN' | undefined;
  let definiteness: 'DEF' | 'INDEF' | undefined;
  let pronFeature: string | undefined;

  for (const p of parts) {
    if (p === 'PREF') {
      role = 'PREFIX';
    } else if (p === 'SUFF') {
      role = 'SUFFIX';
    } else if (p.startsWith('ROOT:')) {
      root = p.slice(5);
    } else if (p.startsWith('LEM:')) {
      lemma = p.slice(4);
    } else if (p.startsWith('FAM:')) {
      fam = p.slice(4);
    } else if (p.startsWith('VF:')) {
      verbForm = p.slice(3);
      grammarTags.push(`Form ${verbForm}`);
    } else if (p === 'ACC' && tag === 'P') {
      pos = 'ACC';
    } else if (p === 'NOM' || p === 'ACC' || p === 'GEN') {
      caseState = p;
      grammarTags.push(p === 'NOM' ? 'مرفوع' : p === 'ACC' ? 'منصوب' : 'مجرور');
    } else if (p === 'IND' || p === 'SUBJ' || p === 'JUS') {
      mood = p;
      grammarTags.push(p === 'IND' ? 'مرفوع' : p === 'SUBJ' ? 'منصوب' : 'مجزوم');
    } else if (p === 'PASS') {
      voice = 'PASS';
      grammarTags.push('Passive (مبني للمجهول)');
    } else if (p === 'ACT') {
      voice = 'ACT';
      grammarTags.push('Active');
    } else if (p === 'PERF' || p === 'IMPF' || p === 'IMPV') {
      aspect = p;
      grammarTags.push(
        p === 'PERF'
          ? 'Perfect Verb (ماضٍ)'
          : p === 'IMPF'
          ? 'Imperfect Verb (مضارع)'
          : 'Imperative (أمر)'
      );
    } else if (p === 'ACT_PCPL' || p === 'PASS_PCPL' || p === 'VN') {
      derivation = p;
      grammarTags.push(
        p === 'ACT_PCPL'
          ? 'Active Participle (اسم فاعل)'
          : p === 'PASS_PCPL'
          ? 'Passive Participle (اسم مفعول)'
          : 'Verbal Noun (مصدر)'
      );
    } else if (p === 'INDEF' || p === 'DEF') {
      definiteness = p;
      grammarTags.push(p === 'INDEF' ? 'Indefinite (نكرة)' : 'Definite (معرفة)');
    } else if (/^[123]?[MF]?[SDP]?$/.test(p) && p.length <= 3 && /[MFSDP123]/.test(p)) {
      if (p.includes('1')) person = '1';
      if (p.includes('2')) person = '2';
      if (p.includes('3')) person = '3';
      if (p.includes('M')) gender = 'M';
      if (p.includes('F')) gender = 'F';
      if (p.includes('S')) number = 'S';
      if (p.includes('D')) number = 'D';
      if (p.includes('P')) number = 'P';
      const personLabel = person === '1' ? '1st person' : person === '2' ? '2nd person' : person === '3' ? '3rd person' : '';
      const genderLabel = gender === 'M' ? 'masculine' : gender === 'F' ? 'feminine' : '';
      const numLabel = number === 'S' ? 'singular' : number === 'D' ? 'dual' : number === 'P' ? 'plural' : '';
      const combined = [personLabel, genderLabel, numLabel].filter(Boolean).join(' ');
      if (combined) grammarTags.push(combined);
    } else if (POS_INFO[p]) {
      pos = p;
    } else if (p.startsWith('PRON:')) {
      pos = 'PRON';
      role = 'SUFFIX';
      pronFeature = p.slice(5);
      if (pronFeature.includes('1')) person = '1';
      if (pronFeature.includes('2')) person = '2';
      if (pronFeature.includes('3')) person = '3';
      if (pronFeature.includes('M')) gender = 'M';
      if (pronFeature.includes('F')) gender = 'F';
      if (pronFeature.includes('S')) number = 'S';
      if (pronFeature.includes('D')) number = 'D';
      if (pronFeature.includes('P')) number = 'P';
      grammarTags.push(`Pronoun (${pronFeature})`);
    } else if (p === 'DET') {
      pos = 'DET';
      role = 'PREFIX';
    } else if (p === 'ADJ' || p === 'PN' || p === 'LOC' || p === 'T' || p === 'DEM' || p === 'REL') {
      pos = p;
    }
  }

  const pgnParts = [
    person === '1' ? '1st person' : person === '2' ? '2nd person' : person === '3' ? '3rd person' : '',
    gender === 'M' ? 'masculine' : gender === 'F' ? 'feminine' : '',
    number === 'S' ? 'singular' : number === 'D' ? 'dual' : number === 'P' ? 'plural' : '',
  ].filter(Boolean);

  const formRoman: Record<string, string> = {
    '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V', '6': 'VI',
    '7': 'VII', '8': 'VIII', '9': 'IX', '10': 'X', '11': 'XI', '12': 'XII',
  };

  let englishDescription = '';
  if (pos === 'V') {
    const bits: string[] = [];
    if (pgnParts.length) bits.push(pgnParts.join(' '));
    if (verbForm && Number(verbForm) > 1) bits.push(`(Form ${formRoman[verbForm] || verbForm})`);
    if (voice === 'PASS') bits.push('passive');
    if (aspect === 'PERF') bits.push('perfect verb');
    else if (aspect === 'IMPF') bits.push('imperfect verb');
    else if (aspect === 'IMPV') bits.push('imperative verb');
    else bits.push('verb');
    if (mood === 'JUS') bits.push('· مجزوم');
    else if (mood === 'SUBJ') bits.push('· منصوب');
    else if (mood === 'IND') bits.push('· مرفوع');
    englishDescription = bits.join(' ');
  } else if (pos === 'N' || pos === 'PN' || pos === 'ADJ') {
    const bits: string[] = [];
    if (derivation === 'ACT_PCPL') bits.push('Active Participle (اسم فاعل)');
    else if (derivation === 'PASS_PCPL') bits.push('Passive Participle (اسم مفعول)');
    else if (derivation === 'VN') bits.push('Verbal Noun (مصدر)');
    else if (pos === 'PN') bits.push('Proper Noun (اسم علم)');
    else if (pos === 'ADJ') bits.push('Adjective (صفة)');
    else bits.push('Noun (اسم)');
    if (caseState === 'NOM') bits.push('· مرفوع');
    else if (caseState === 'ACC') bits.push('· منصوب');
    else if (caseState === 'GEN') bits.push('· مجرور');
    if (definiteness === 'INDEF') bits.push('· indefinite');
    if (gender === 'M') bits.push('masculine');
    else if (gender === 'F') bits.push('feminine');
    if (number === 'S') bits.push('singular');
    else if (number === 'D') bits.push('dual');
    else if (number === 'P') bits.push('plural');
    if (verbForm && Number(verbForm) > 1) bits.push(`(Form ${formRoman[verbForm] || verbForm})`);
    if (voice === 'PASS' && !derivation) bits.push('passive');
    englishDescription = bits.join(' ');
  } else if (pos === 'LOC' || pos === 'T') {
    const bits: string[] = [pos === 'LOC' ? 'Location Adverb (ظرف مكان)' : 'Time Adverb (ظرف زمان)'];
    if (caseState === 'ACC') bits.push('· منصوب');
    else if (caseState === 'GEN') bits.push('· مجرور');
    else if (caseState === 'NOM') bits.push('· مرفوع');
    englishDescription = bits.join(' ');
  } else if (pos === 'PRON') {
    const bits = [...pgnParts];
    bits.push('pronoun');
    englishDescription = bits.join(' ');
  } else if (pos === 'REL' || pos === 'DEM') {
    const bits = [...pgnParts];
    bits.push(pos === 'REL' ? 'relative pronoun' : 'demonstrative pronoun');
    englishDescription = bits.join(' ');
  } else {
    const basePosLabel = POS_INFO[pos]?.en || pos;
    englishDescription = basePosLabel;
  }

  if (tag === 'V' && lemma) {
    lemma = normalizeVerbPastLemma(lemma, verbForm || '1', root) || toThirdPersonImpf(lemma);
  }

  return {
    pos,
    role,
    root,
    lemma,
    fam,
    grammarTags,
    englishDescription,
    caseState,
    mood,
    voice,
    verbForm,
    aspect,
    derivation,
    gender,
    number,
    person,
    rawFeatures: raw,
  };
}

function buildSuffixPronounArabic(seg: MorphSegment, prevNonDet: MorphSegment | undefined): string {
  const txt = seg.arabic;
  const clean = txt.replace(/[\u064B-\u065F\u0670\u06DF-\u06ED]/g, '');
  let pronName = 'الضمير';

  if (prevNonDet?.pos === 'V' && clean.startsWith('ت')) {
    pronName = 'والتاء ضمير متصل';
  } else if (prevNonDet?.pos === 'V' && clean.startsWith('و')) {
    pronName = 'والواو ضمير متصل';
  } else if (prevNonDet?.pos === 'V' && clean === 'ا') {
    pronName = 'والألف ضمير متصل';
  } else if (prevNonDet?.pos === 'V' && clean === 'ن') {
    pronName = 'والنون ضمير متصل';
  } else if (clean === 'نا') {
    pronName = 'و«نا» ضمير متصل';
  } else if (clean.startsWith('ك')) {
    pronName = 'والكاف ضمير متصل';
  } else if (clean.startsWith('ه')) {
    pronName = 'والهاء ضمير متصل';
  } else if (clean === 'ى' || clean === 'ي' || clean === 'نى' || (seg.person === '1' && seg.number === 'S')) {
    pronName = 'والياء ضمير متصل';
  } else if (seg.person === '2') {
    pronName = 'والكاف ضمير متصل';
  }

  if (prevNonDet?.pos === 'ACC') {
    const famLabel = prevNonDet.fam === 'إِنّ' || prevNonDet.lemma === 'أَنّ' || prevNonDet.lemma === 'إِنّ' ? '«ان»' : '';
    return `${pronName} في محل نصب اسم ${famLabel}`.trim();
  }
  if (prevNonDet?.pos === 'P') {
    return `${pronName} في محل جر بحرف الجر`;
  }
  if (prevNonDet?.pos === 'V') {
    const isSubject =
      clean.startsWith('و') ||
      clean === 'ا' ||
      clean.startsWith('ت') ||
      clean === 'ن' ||
      (clean === 'نا' && prevNonDet.rawFeatures.includes('PERF'));
    return isSubject
      ? `${pronName} في محل رفع فاعل`
      : `${pronName} في محل نصب مفعول به`;
  }
  return `${pronName} في محل جر بالاضافة`;
}

function finalizeWordMorphology(word: WordMorphology): void {
  const nonDet = word.segments.filter((s) => s.pos !== 'DET');
  nonDet.forEach((seg, idx) => {
    if (seg.pos === 'PRON' && seg.role === 'SUFFIX') {
      const prev = idx > 0 ? nonDet[idx - 1] : undefined;
      const pgnParts = [
        seg.person === '1' ? '1st person' : seg.person === '2' ? '2nd person' : seg.person === '3' ? '3rd person' : '',
        seg.gender === 'M' ? 'masculine' : seg.gender === 'F' ? 'feminine' : '',
        seg.number === 'S' ? 'singular' : seg.number === 'D' ? 'dual' : seg.number === 'P' ? 'plural' : '',
      ].filter(Boolean);
      const roleWord =
        prev && (prev.pos === 'N' || prev.pos === 'PN' || prev.pos === 'ADJ' || prev.pos === 'LOC' || prev.pos === 'T')
          ? 'possessive pronoun'
          : prev && (prev.pos === 'ACC' || prev.pos === 'P')
          ? 'object pronoun'
          : prev && prev.pos === 'V'
          ? (seg.arabic.includes('و') || seg.arabic === 'ا' || seg.arabic.startsWith('ت') || seg.arabic.startsWith('نَ')
              ? 'subject pronoun'
              : 'object pronoun')
          : 'personal pronoun';
      seg.englishDescription = [...pgnParts, roleWord].filter(Boolean).join(' ');
    }
  });

  const arParts: string[] = [];
  nonDet.forEach((seg, idx) => {
    const prev = idx > 0 ? nonDet[idx - 1] : undefined;
    if (seg.pos === 'PRON' && seg.role === 'SUFFIX' && prev) {
      arParts.push(buildSuffixPronounArabic(seg, prev));
      return;
    }

    if (seg.pos === 'N' || seg.pos === 'PN' || seg.pos === 'ADJ') {
      const base = seg.pos === 'PN' ? 'اسم علم' : seg.pos === 'ADJ' ? 'نعت' : 'اسم';
      const irab =
        seg.caseState === 'NOM' ? 'مرفوع' : seg.caseState === 'ACC' ? 'منصوب' : seg.caseState === 'GEN' ? 'مجرور' : '';
      arParts.push([base, irab].filter(Boolean).join(' '));
    } else if (seg.pos === 'V') {
      const aspect = seg.rawFeatures.includes('PERF')
        ? 'فعل ماض'
        : seg.rawFeatures.includes('IMPF')
        ? 'فعل مضارع'
        : seg.rawFeatures.includes('IMPV')
        ? 'فعل أمر'
        : 'فعل';
      const moodAr = seg.mood === 'JUS' ? 'مجزوم' : seg.mood === 'SUBJ' ? 'منصوب' : '';
      const passAr = seg.voice === 'PASS' ? 'مبني للمجهول' : '';
      arParts.push([aspect, passAr, moodAr].filter(Boolean).join(' '));
    } else if (seg.pos === 'LOC' || seg.pos === 'T') {
      const base = seg.pos === 'LOC' ? 'ظرف مكان' : 'ظرف زمان';
      const irab = seg.caseState === 'ACC' ? 'منصوب' : seg.caseState === 'GEN' ? 'مجرور' : '';
      arParts.push([base, irab].filter(Boolean).join(' '));
    } else if (seg.pos === 'ACC' && (seg.fam === 'إِنّ' || seg.lemma === 'أَنّ' || seg.lemma === 'إِنّ')) {
      arParts.push('حرف نصب من اخوات «ان»');
    } else if (seg.pos === 'P' && seg.role === 'PREFIX') {
      if (seg.arabic.startsWith('ب')) arParts.push('الباء حرف جر');
      else if (seg.arabic.startsWith('ل')) arParts.push('اللام حرف جر');
      else if (seg.arabic.startsWith('ك')) arParts.push('الكاف حرف جر');
      else if (seg.arabic.startsWith('و')) arParts.push('واو القسم');
      else if (seg.arabic.startsWith('ت')) arParts.push('تاء القسم');
      else arParts.push('حرف جر');
    } else if (seg.pos === 'CONJ') {
      arParts.push(
        seg.arabic.startsWith('و')
          ? 'الواو عاطفة'
          : seg.arabic.startsWith('ف')
          ? 'الفاء عاطفة'
          : 'حرف عطف'
      );
    } else if (seg.pos === 'REM') {
      arParts.push(
        seg.arabic.startsWith('ف')
          ? 'الفاء استئنافية'
          : seg.arabic.startsWith('و')
          ? 'الواو استئنافية'
          : 'حرف استئناف'
      );
    } else if (seg.pos === 'FUT') {
      arParts.push(seg.arabic.startsWith('س') ? 'السين حرف استقبال' : 'حرف استقبال');
    } else if (seg.pos === 'EMPH') {
      arParts.push(seg.arabic.startsWith('ل') ? 'اللام للتوكيد' : 'حرف توكيد');
    } else if (seg.pos === 'INTG') {
      arParts.push(seg.arabic === 'أَ' ? 'الهمزة للاستفهام' : 'حرف استفهام');
    } else {
      arParts.push(POS_INFO[seg.pos]?.ar || seg.posArabic);
    }
  });

  word.corpusArabicLine = arParts.filter(Boolean).join(' ').replace(/\s+و/g, ' و');
}

function parseAyahMorphologyOnDemand(ayahKey: string): WordMorphology[] {
  const lines = store.rawMorphByAyah.get(ayahKey);
  if (!lines || lines.length === 0) return [];

  const result: WordMorphology[] = [];
  let lastWordKey = '';
  let currentWord: WordMorphology | null = null;

  for (const line of lines) {
    const cols = line.split('\t');
    if (cols.length < 4) continue;

    const [loc, arabic, tag, featStr] = cols;
    const locParts = loc.split(':');
    if (locParts.length !== 4) continue;
    const surah = Number(locParts[0]);
    const ayah = Number(locParts[1]);
    const wordIndex = Number(locParts[2]);
    const segmentIndex = Number(locParts[3]);
    const wordKey = `${surah}:${ayah}:${wordIndex}`;

    const parsed = parseMorphFeatures(tag, featStr);
    const posMeta = POS_INFO[parsed.pos] || { en: parsed.pos, ar: parsed.pos, color: '#64748B' };

    const seg: MorphSegment = {
      location: loc,
      wordIndex,
      segmentIndex,
      arabic,
      pos: parsed.pos,
      posLabel: posMeta.en,
      posArabic: posMeta.ar,
      role: parsed.role,
      root: parsed.root,
      lemma: parsed.lemma,
      fam: parsed.fam,
      features: featStr.split('|'),
      grammarTags: parsed.grammarTags,
      englishDescription: parsed.englishDescription,
      arabicDescription: posMeta.ar,
      caseState: parsed.caseState,
      mood: parsed.mood,
      voice: parsed.voice,
      verbForm: parsed.verbForm,
      aspect: parsed.aspect,
      derivation: parsed.derivation,
      gender: parsed.gender,
      number: parsed.number,
      person: parsed.person,
      rawFeatures: featStr,
    };

    if (wordKey !== lastWordKey) {
      if (currentWord) finalizeWordMorphology(currentWord);
      lastWordKey = wordKey;
      currentWord = {
        surah,
        ayah,
        wordIndex,
        location: wordKey,
        arabicFull: arabic,
        segments: [seg],
        primaryPos: parsed.pos,
        primaryPosLabel: posMeta.en,
        root: parsed.root,
        lemma: parsed.lemma,
      };
      result.push(currentWord);
    } else if (currentWord) {
      currentWord.arabicFull += arabic;
      currentWord.segments.push(seg);
      if (parsed.role === 'STEM') {
        currentWord.primaryPos = parsed.pos;
        currentWord.primaryPosLabel = posMeta.en;
        if (parsed.root) currentWord.root = parsed.root;
        if (parsed.lemma) currentWord.lemma = parsed.lemma;
      } else {
        if (!currentWord.root && parsed.root) currentWord.root = parsed.root;
        if (!currentWord.lemma && parsed.lemma) currentWord.lemma = parsed.lemma;
      }
    }
  }
  if (currentWord) finalizeWordMorphology(currentWord);
  return result;
}

function parseSyntaxBlockOnDemand(
  blockText: string,
  graphNumber: number,
  primaryAyahKey: string,
  morphLookupCache: Map<string, WordMorphology[]>
): ParsedSyntaxGraph {
  const lines = blockText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('--'));

  const nodes: SyntaxNode[] = [];
  const edges: SyntaxEdge[] = [];
  let wordGroupSeq = 0;

  const getMorphForAyah = (key: string): WordMorphology[] => {
    let m = morphLookupCache.get(key);
    if (!m) {
      m = parseAyahMorphologyOnDemand(key);
      morphLookupCache.set(key, m);
    }
    return m;
  };

  for (const line of lines) {
    const eqIdx = line.indexOf(' = ');
    if (eqIdx >= 0) {
      const namesRaw = line.slice(0, eqIdx).split(',').map((s) => s.trim());
      const def = line.slice(eqIdx + 3).trim();
      const parenIdx = def.indexOf('(');
      if (parenIdx === -1) continue;
      const tag = def.slice(0, parenIdx).trim();
      const value = def.slice(parenIdx + 1, def.length - 1).trim();

      if (tag === 'word' || tag === 'reference') {
        const locParts = value.split(':');
        const surah = Number(locParts[0]);
        const ayah = Number(locParts[1]);
        const wordIdx = Number(locParts[2]);
        const ayahKey = `${surah}:${ayah}`;
        const morphWords = getMorphForAyah(ayahKey);
        const wordMorph = morphWords.find((w) => w.wordIndex === wordIdx);

        const syntaxSegments = wordMorph?.segments.filter((s) => s.pos !== 'DET') || [];
        const matchedSegments =
          syntaxSegments.length === namesRaw.length
            ? syntaxSegments
            : wordMorph?.segments || [];

        wordGroupSeq++;
        const wordGroupId = `${tag}-${value}-${wordGroupSeq}`;
        const displaySegments = (wordMorph?.segments || []).map((s) => ({
          arabic: s.arabic,
          pos: s.pos,
          posArabic: s.posArabic,
          isDet: s.pos === 'DET',
        }));

        namesRaw.forEach((nodeId, idx) => {
          const seg = matchedSegments[idx] || wordMorph?.segments[idx];
          const posCode = seg?.pos || wordMorph?.primaryPos || 'N';
          const posMeta = POS_INFO[posCode] || { en: posCode, ar: posCode };
          nodes.push({
            nodeIndex: nodes.length,
            nodeId,
            kind: tag === 'reference' ? 'reference' : 'word',
            location: value,
            segmentIndex: idx,
            arabic: seg?.arabic || wordMorph?.arabicFull || value,
            pos: posCode,
            posArabic: posMeta.ar,
            fam: seg?.fam,
            wordGroupId,
            displaySegments: idx === 0 ? displaySegments : undefined,
            wordStart: wordIdx,
            wordEnd: wordIdx,
          });
        });
      } else if (PHRASE_INFO[tag]) {
        const dashIdx = value.indexOf(' - ');
        if (dashIdx >= 0) {
          const sId = value.slice(0, dashIdx).trim();
          const eId = value.slice(dashIdx + 3).trim();
          const sNode = parseInt(sId.slice(1), 10) - 1;
          const eNode = parseInt(eId.slice(1), 10) - 1;
          nodes.push({
            nodeIndex: nodes.length,
            nodeId: namesRaw[0],
            kind: 'phrase',
            phraseType: tag,
            phraseLabel: PHRASE_INFO[tag].en,
            phraseArabic: PHRASE_INFO[tag].ar,
            startNode: sNode,
            endNode: eNode,
          });
        }
      } else {
        const posMeta = POS_INFO[tag] || { en: tag, ar: tag };
        wordGroupSeq++;
        nodes.push({
          nodeIndex: nodes.length,
          nodeId: namesRaw[0],
          kind: 'elided',
          arabic: value === '*' ? '(*)' : value,
          pos: tag,
          posArabic: posMeta.ar,
          wordGroupId: `elided-${wordGroupSeq}`,
        });
      }
    } else {
      const parenIdx = line.indexOf('(');
      if (parenIdx === -1) continue;
      const tag = line.slice(0, parenIdx).trim();
      const inner = line.slice(parenIdx + 1, line.length - 1).trim();
      const dashIdx = inner.indexOf(' - ');
      if (dashIdx === -1) continue;
      const fromId = inner.slice(0, dashIdx).trim();
      const toId = inner.slice(dashIdx + 3).trim();
      const fromNode = parseInt(fromId.slice(1), 10) - 1;
      const toNode = parseInt(toId.slice(1), 10) - 1;
      const rel = RELATION_INFO[tag] || { ar: tag, en: tag, desc: '' };

      let arabicLabel = rel.ar;
      if (tag === 'subjx' || tag === 'predx') {
        const headFam = nodes[toNode]?.fam || nodes[fromNode]?.fam;
        if (headFam === 'إِنّ') {
          arabicLabel = tag === 'subjx' ? 'اسم «ان»' : 'خبر «ان»';
        } else if (headFam === 'كَان') {
          arabicLabel = tag === 'subjx' ? 'اسم «كان»' : 'خبر «كان»';
        } else if (headFam === 'كَاد') {
          arabicLabel = tag === 'subjx' ? 'اسم «كاد»' : 'خبر «كاد»';
        }
      }

      edges.push({
        fromNode,
        toNode,
        tag,
        arabicLabel,
        englishLabel: rel.en,
        description: rel.desc,
      });
    }
  }

  return {
    graphNumber,
    ayahKey: primaryAyahKey,
    source: 'qac-gold-treebank',
    nodes,
    edges,
  };
}

function normalizeEqtbRelTag(rawRel: string): string {
  const cleaned = rawRel.trim();
  if (!cleaned) return '';
  if (cleaned.includes('<<')) {
    const prefix = cleaned.split('<<')[0].trim().toLowerCase();
    if (prefix === 'pred') return 'predx';
    if (prefix === 'subj') return 'subjx';
    return prefix;
  }
  return cleaned.toLowerCase();
}

function cleanEqtbGloss(raw: string): string | undefined {
  if (!raw || raw === '_' || raw === 'ـ') return undefined;
  const trimmed = raw.replace(/^"+|"+$/g, '').replace(/""/g, '"').trim();
  return trimmed && trimmed !== '_' ? trimmed : undefined;
}

interface EqtbRow {
  sentenceId: string;
  tokenId: number;
  location: string;
  chapterId: number;
  verseId: number;
  uthmaniToken: string;
  phonetic: string;
  trans: string;
  pos: string;
  posAr: string;
  relLabel: string;
  relLabelAr: string;
  refTokenId: number;
  isConstituent: string;
  constituentsLoc: string;
  constituentLabel: string;
  dependRel: string;
  headRel: string;
}

function parseEqtbSentenceOnDemand(
  sentenceBlock: string,
  graphNumber: number,
  primaryAyahKey: string,
  morphLookupCache: Map<string, WordMorphology[]>
): ParsedSyntaxGraph {
  const h = store.eqtbHeaderIdx;
  const rows: EqtbRow[] = [];

  for (const line of sentenceBlock.split('\n')) {
    if (!line) continue;
    const c = line.split('\t');
    rows.push({
      sentenceId: c[h.sentence_id],
      tokenId: Number(c[h.token_id]),
      location: c[h.location],
      chapterId: Number(c[h.chapter_id]),
      verseId: Number(c[h.verse_id]),
      uthmaniToken: c[h.uthmani_token],
      phonetic: c[h.phonetic],
      trans: c[h.trans],
      pos: c[h.pos],
      posAr: c[h.pos_ar],
      relLabel: c[h.rel_label],
      relLabelAr: c[h.rel_label_ar],
      refTokenId: c[h.ref_token_id] === '_' || c[h.ref_token_id] === '-1' ? -1 : Number(c[h.ref_token_id]),
      isConstituent: c[h.is_constituent],
      constituentsLoc: c[h.constituents_loc],
      constituentLabel: c[h.constituent_label],
      dependRel: c[h.depend_rel],
      headRel: c[h.head_rel],
    });
  }

  rows.sort((a, b) => a.tokenId - b.tokenId);

  const nodes: SyntaxNode[] = [];
  const edges: SyntaxEdge[] = [];
  const tokenToNodeIdx = new Map<number, number>();
  const rowToPhraseNodeIdx = new Map<number, number>();
  const phraseSpanCache = new Map<string, number>();

  const wordGroupSeen = new Set<string>();
  const skippedDetTids: number[] = [];

  const getMorphForAyah = (key: string): WordMorphology[] => {
    let m = morphLookupCache.get(key);
    if (!m) {
      m = parseAyahMorphologyOnDemand(key);
      morphLookupCache.set(key, m);
    }
    return m;
  };

  for (const row of rows) {
    const cleanLoc = row.location && row.location !== '_' ? row.location.replace(/[()]/g, '') : '';
    const isElided = !cleanLoc || row.uthmaniToken.startsWith('(');

    if (!isElided && row.pos === 'DET' && (row.relLabel === 'NonRel' || row.relLabel === '_')) {
      skippedDetTids.push(row.tokenId);
      continue;
    }

    let canonicalArabic = row.uthmaniToken;
    let wordNum: number | undefined;
    let segIdx0: number | undefined;
    let shortLoc: string | undefined;
    let locAyahKey: string | undefined;
    let wordMorphRef: WordMorphology | undefined;

    if (!isElided && cleanLoc) {
      const parts = cleanLoc.split(':').map(Number);
      if (parts.length === 4) {
        const [s, a, w, seg] = parts;
        locAyahKey = `${s}:${a}`;
        wordNum = w;
        segIdx0 = seg - 1;
        shortLoc = `${s}:${a}:${w}`;
        wordMorphRef = getMorphForAyah(locAyahKey).find((wm) => wm.wordIndex === w);
        const segMorph = wordMorphRef?.segments[segIdx0];
        if (segMorph?.arabic) {
          canonicalArabic = segMorph.arabic;
        }
      }
    }

    const isReference = !isElided && Boolean(locAyahKey && locAyahKey !== primaryAyahKey);

    const posCode = row.pos || 'N';
    const posMeta = POS_INFO[posCode] || { en: posCode, ar: row.posAr || posCode };
    const nodeIdx = nodes.length;
    tokenToNodeIdx.set(row.tokenId, nodeIdx);

    while (skippedDetTids.length > 0) {
      const detTid = skippedDetTids.shift()!;
      tokenToNodeIdx.set(detTid, nodeIdx);
    }

    const wgKey = isElided
      ? `elided-${row.sentenceId}-${row.tokenId}`
      : `${isReference ? 'reference' : 'word'}-${shortLoc || row.tokenId}-${row.sentenceId}`;
    const isFirstInWordGroup = !wordGroupSeen.has(wgKey);
    if (isFirstInWordGroup) {
      wordGroupSeen.add(wgKey);
    }

    const displaySegments =
      isFirstInWordGroup && !isElided && wordMorphRef
        ? wordMorphRef.segments.map((s) => ({
            arabic: s.arabic,
            pos: s.pos,
            posArabic: s.posArabic,
            isDet: s.pos === 'DET',
          }))
        : undefined;

    nodes.push({
      nodeIndex: nodeIdx,
      nodeId: `n${nodeIdx + 1}`,
      kind: isElided ? 'elided' : isReference ? 'reference' : 'word',
      location: shortLoc,
      segmentIndex: segIdx0,
      arabic: canonicalArabic,
      phonetic: isFirstInWordGroup ? cleanEqtbGloss(row.phonetic) : undefined,
      translation: isFirstInWordGroup ? cleanEqtbGloss(row.trans) : undefined,
      pos: posCode,
      posArabic: row.posAr && row.posAr !== '_' ? row.posAr : posMeta.ar,
      wordGroupId: wgKey,
      displaySegments,
      wordStart: wordNum,
      wordEnd: wordNum,
    });
  }

  for (const row of rows) {
    if (
      (row.isConstituent === '1' || row.dependRel === '1') &&
      row.constituentsLoc &&
      row.constituentsLoc !== '_' &&
      PHRASE_INFO[row.constituentLabel]
    ) {
      const m = row.constituentsLoc.match(/^\[(\d+)-(\d+)\]$/);
      if (!m) continue;
      const sNode = tokenToNodeIdx.get(Number(m[1]));
      const eNode = tokenToNodeIdx.get(Number(m[2]));
      if (sNode === undefined || eNode === undefined) continue;

      const spanKey = `${row.constituentLabel}:${sNode}-${eNode}`;
      let phraseIdx = phraseSpanCache.get(spanKey);
      if (phraseIdx === undefined) {
        phraseIdx = nodes.length;
        phraseSpanCache.set(spanKey, phraseIdx);
        nodes.push({
          nodeIndex: phraseIdx,
          nodeId: `n${phraseIdx + 1}`,
          kind: 'phrase',
          phraseType: row.constituentLabel,
          phraseLabel: PHRASE_INFO[row.constituentLabel].en,
          phraseArabic: PHRASE_INFO[row.constituentLabel].ar,
          startNode: Math.min(sNode, eNode),
          endNode: Math.max(sNode, eNode),
        });
      }
      rowToPhraseNodeIdx.set(row.tokenId, phraseIdx);
    }
  }

  for (const row of rows) {
    if (
      !row.relLabel ||
      row.relLabel === 'NonRel' ||
      row.relLabel === 'root' ||
      row.relLabel === '_' ||
      row.refTokenId < 0 ||
      row.dependRel === '-1'
    ) {
      continue;
    }

    const fromNode =
      row.dependRel === '1'
        ? rowToPhraseNodeIdx.get(row.tokenId) ?? tokenToNodeIdx.get(row.tokenId)
        : tokenToNodeIdx.get(row.tokenId);

    const toNode =
      row.headRel === '1'
        ? rowToPhraseNodeIdx.get(row.refTokenId) ?? tokenToNodeIdx.get(row.refTokenId)
        : tokenToNodeIdx.get(row.refTokenId);

    if (fromNode === undefined || toNode === undefined || fromNode === toNode) continue;

    const normTag = normalizeEqtbRelTag(row.relLabel);
    const relMeta = RELATION_INFO[normTag];
    const arabicLabel =
      row.relLabelAr && row.relLabelAr !== '_' && row.relLabelAr !== 'ـ'
        ? row.relLabelAr
        : relMeta?.ar || normTag;

    edges.push({
      fromNode,
      toNode,
      tag: normTag,
      arabicLabel,
      englishLabel: relMeta?.en || row.relLabel,
      description: relMeta?.desc || `${row.relLabel} dependency relation`,
    });
  }

  return {
    graphNumber,
    ayahKey: primaryAyahKey,
    source: 'eqtb-noorbayan',
    nodes,
    edges,
  };
}

async function indexMorphologyStream(filePath: string): Promise<Array<[number, number, number]>> {
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf-8' }),
    crlfDelay: Infinity,
  });

  const tokenCoords: Array<[number, number, number]> = [];
  let lastWordKey = '';

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const t1 = line.indexOf('\t');
    if (t1 === -1) continue;
    const loc = line.slice(0, t1);
    const p = loc.split(':');
    if (p.length !== 4) continue;
    const surah = Number(p[0]);
    const ayah = Number(p[1]);
    const wordIndex = Number(p[2]);
    const ayahKey = `${surah}:${ayah}`;
    const wordKey = `${ayahKey}:${wordIndex}`;

    store.totalMorphSegments++;
    if (wordKey !== lastWordKey) {
      lastWordKey = wordKey;
      store.totalMorphWords++;
      tokenCoords.push([surah, ayah, wordIndex]);
    }

    let arr = store.rawMorphByAyah.get(ayahKey);
    if (!arr) {
      arr = [];
      store.rawMorphByAyah.set(ayahKey, arr);
    }
    arr.push(line);
  }

  return tokenCoords;
}

async function indexIrabStream(
  filePath: string,
  tokenCoords: Array<[number, number, number]>
): Promise<void> {
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf-8' }),
    crlfDelay: Infinity,
  });

  let cursor = 0;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const tabIdx = line.indexOf('\t');
    if (tabIdx === -1) continue;
    const spanCount = parseInt(line.slice(0, tabIdx), 10);
    const irabText = line.slice(tabIdx + 1).replace(/\\n/g, '\n').trim();
    if (isNaN(spanCount) || spanCount <= 0) continue;

    const startToken = tokenCoords[cursor];
    const endToken = tokenCoords[Math.min(cursor + spanCount - 1, tokenCoords.length - 1)];
    if (startToken && endToken) {
      const ayahKey = `${startToken[0]}:${startToken[1]}`;
      let arr = store.irabByAyah.get(ayahKey);
      if (!arr) {
        arr = [];
        store.irabByAyah.set(ayahKey, arr);
      }
      arr.push({
        wordStart: startToken[2],
        wordEnd:
          endToken[0] === startToken[0] && endToken[1] === startToken[1]
            ? endToken[2]
            : startToken[2],
        text: irabText,
      });
    }
    cursor += spanCount;
  }
}

async function indexSyntaxStream(filePath: string): Promise<void> {
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf-8' }),
    crlfDelay: Infinity,
  });

  let blockLines: string[] = [];

  const flushBlock = () => {
    if (blockLines.length === 0) return;
    let primaryAyahKey = '';
    for (const l of blockLines) {
      const eqIdx = l.indexOf(' = word(');
      if (eqIdx > 0) {
        const val = l.slice(eqIdx + 8, l.length - 1).trim();
        const parts = val.split(':');
        if (parts.length >= 2) {
          primaryAyahKey = `${Number(parts[0])}:${Number(parts[1])}`;
          break;
        }
      }
    }
    if (primaryAyahKey) {
      const sNum = Number(primaryAyahKey.split(':')[0]);
      store.goldSurahs.add(sNum);
      let arr = store.rawSyntaxByAyah.get(primaryAyahKey);
      if (!arr) {
        arr = [];
        store.rawSyntaxByAyah.set(primaryAyahKey, arr);
        store.goldAyahCount++;
      }
      arr.push(blockLines.join('\n'));
    }
    blockLines = [];
  };

  for await (const rawLine of rl) {
    const trimmed = rawLine.trim();
    if (trimmed === 'go') {
      flushBlock();
    } else if (trimmed.length > 0 && !trimmed.startsWith('--')) {
      blockLines.push(trimmed);
    }
  }
  flushBlock();
}

async function indexEqtbStream(csvPath: string): Promise<void> {
  const rl = readline.createInterface({
    input: fs.createReadStream(csvPath, { encoding: 'utf-8' }),
    crlfDelay: Infinity,
  });

  let isHeader = true;
  let iSid = 0;
  let iCh = 0;
  let iVr = 0;
  let iLoc = 0;
  let iPh = -1;
  let iTr = -1;
  let iHeadRel = 0;

  const cleanCsvGloss = (raw: string | undefined): string => {
    if (!raw || raw === '_') return '';
    let s = raw.trim();
    if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
      s = s.slice(1, -1).replace(/""/g, '"').trim();
    }
    return s.replace(/^"+|"+$/g, '').trim();
  };

  const sentences = new Map<string, { lines: string[]; ayahKeys: Set<string> }>();

  for await (const line of rl) {
    if (isHeader) {
      isHeader = false;
      const headers = line.split('\t').map((h) => h.replace(/^\uFEFF/, '').trim());
      const names = [
        'sentence_id', 'token_id', 'location', 'chapter_id', 'verse_id',
        'uthmani_token', 'phonetic', 'trans', 'pos', 'pos_ar',
        'rel_label', 'rel_label_ar', 'ref_token_id', 'is_constituent',
        'constituents_loc', 'constituent_label', 'depend_rel', 'head_rel',
      ];
      for (const n of names) {
        store.eqtbHeaderIdx[n] = headers.indexOf(n);
      }
      iSid = store.eqtbHeaderIdx.sentence_id;
      iCh = store.eqtbHeaderIdx.chapter_id;
      iVr = store.eqtbHeaderIdx.verse_id;
      iLoc = store.eqtbHeaderIdx.location;
      iPh = store.eqtbHeaderIdx.phonetic;
      iTr = store.eqtbHeaderIdx.trans;
      iHeadRel = store.eqtbHeaderIdx.head_rel;
      continue;
    }

    if (!line) continue;
    const c = line.split('\t');
    if (c.length <= iHeadRel) continue;

    // Index full-Quran WBW phonetic + trans glosses for ALL 114 Surahs
    const locVal = c[iLoc];
    if (locVal && locVal !== '_') {
      const cleanLoc = locVal.replace(/[()]/g, '');
      const parts = cleanLoc.split(':');
      if (parts.length >= 3) {
        const wordKey = `${Number(parts[0])}:${Number(parts[1])}:${Number(parts[2])}`;
        const ph = cleanCsvGloss(iPh >= 0 ? c[iPh] : '');
        const tr = cleanCsvGloss(iTr >= 0 ? c[iTr] : '');
        if (tr || ph) {
          const prevGloss = store.wbwGlossByWord.get(wordKey);
          if (!prevGloss) {
            store.wbwGlossByWord.set(wordKey, { phonetic: ph, trans: tr });
          } else {
            if (!prevGloss.phonetic && ph) prevGloss.phonetic = ph;
            if (tr && !prevGloss.trans) prevGloss.trans = tr;
            else if (tr && prevGloss.trans && !prevGloss.trans.includes(tr)) {
              prevGloss.trans = `${prevGloss.trans} ${tr}`.trim();
            }
          }
        }
      }
    }

    const chapterId = Number(c[iCh]);
    const verseId = Number(c[iVr]);
    if (!chapterId || !verseId) continue;

    const ayahKey = `${chapterId}:${verseId}`;
    if (store.rawSyntaxByAyah.has(ayahKey)) continue;

    const sid = c[iSid];
    let bucket = sentences.get(sid);
    if (!bucket) {
      bucket = { lines: [], ayahKeys: new Set() };
      sentences.set(sid, bucket);
    }
    bucket.lines.push(line);

    if (locVal && locVal !== '_') {
      const cleanLoc = locVal.replace(/[()]/g, '');
      const parts = cleanLoc.split(':');
      if (parts.length === 4) {
        bucket.ayahKeys.add(`${Number(parts[0])}:${Number(parts[1])}`);
      } else {
        bucket.ayahKeys.add(ayahKey);
      }
    } else {
      bucket.ayahKeys.add(ayahKey);
    }
  }

  for (const [, bucket] of sentences) {
    const blockIdx = store.eqtbSentenceBlocks.length;
    store.eqtbSentenceBlocks.push(bucket.lines.join('\n'));
    for (const ak of bucket.ayahKeys) {
      if (store.rawSyntaxByAyah.has(ak)) continue;
      const sNum = Number(ak.split(':')[0]);
      store.eqtbSurahs.add(sNum);
      let arr = store.rawEqtbByAyah.get(ak);
      if (!arr) {
        arr = [];
        store.rawEqtbByAyah.set(ak, arr);
        store.eqtbAyahCount++;
      }
      arr.push(blockIdx);
    }
  }
}

export async function ensureQuranLinguisticsLoaded(): Promise<void> {
  if (store.ready) return;
  if (store.loadingPromise) return store.loadingPromise;

  store.loadingPromise = (async () => {
    try {
      // Process sequentially to minimize peak memory on 512MB hosts (Render free tier)
      const morphPath = await fetchToCacheFile(MORPHOLOGY_URL, 'quran-morphology.txt');
      let tokenCoords: Array<[number, number, number]> | null = await indexMorphologyStream(morphPath);

      const irabPath = await fetchToCacheFile(IRAB_URL, 'irab.tsv');
      await indexIrabStream(irabPath, tokenCoords);
      tokenCoords = null; // Free transient token index immediately

      const syntaxPath = await fetchToCacheFile(SYNTAX_URL, 'syntax.txt');
      await indexSyntaxStream(syntaxPath);

      const eqtbCsvPath = await ensureEqtbCsvFile();
      await indexEqtbStream(eqtbCsvPath);

      store.ready = true;
      console.log(
        `[QuranData] Indexed ${store.totalMorphWords} words (${store.totalMorphSegments} segments), ${store.goldAyahCount} QAC Gold + ${store.eqtbAyahCount} EQTB (${store.goldAyahCount + store.eqtbAyahCount}/6236 ayahs), ${store.irabByAyah.size} irab ayahs.`
      );
    } catch (err) {
      store.loadingPromise = null;
      throw err;
    }
  })();

  return store.loadingPromise;
}

export async function getAyahLinguistics(surah: number, ayah: number) {
  await ensureQuranLinguisticsLoaded();
  const ayahKey = `${surah}:${ayah}`;

  const cached = store.ayahLruCache.get(ayahKey);
  if (cached) {
    store.ayahLruCache.delete(ayahKey);
    store.ayahLruCache.set(ayahKey, cached);
    return cached;
  }

  const words = parseAyahMorphologyOnDemand(ayahKey);
  const morphLookupCache = new Map<string, WordMorphology[]>([[ayahKey, words]]);

  const goldBlocks = store.rawSyntaxByAyah.get(ayahKey);
  const eqtbBlockIds = store.rawEqtbByAyah.get(ayahKey);
  const hasGoldTreebank = Boolean(goldBlocks && goldBlocks.length > 0);

  const graphs: ParsedSyntaxGraph[] = hasGoldTreebank
    ? goldBlocks!.map((blk, idx) =>
        parseSyntaxBlockOnDemand(blk, idx + 1, ayahKey, morphLookupCache)
      )
    : (eqtbBlockIds || []).map((blockIdx, idx) =>
        parseEqtbSentenceOnDemand(
          store.eqtbSentenceBlocks[blockIdx],
          idx + 1,
          ayahKey,
          morphLookupCache
        )
      );

  const irab = store.irabByAyah.get(ayahKey) || [];

  const payload: CachedAyahPayload = {
    ayahKey,
    surah,
    ayah,
    hasGoldTreebank,
    graphSource: hasGoldTreebank ? 'qac-gold-treebank' : 'eqtb-noorbayan',
    words,
    graphs,
    irab,
  };

  store.ayahLruCache.set(ayahKey, payload);
  if (store.ayahLruCache.size > 100) {
    const oldestKey = store.ayahLruCache.keys().next().value;
    if (oldestKey) store.ayahLruCache.delete(oldestKey);
  }

  return payload;
}

export async function getCoverageSummary() {
  await ensureQuranLinguisticsLoaded();
  const totalCovered = store.goldAyahCount + store.eqtbAyahCount;
  return {
    totalQuranSurahs: 114,
    totalQuranAyahs: 6236,
    totalQuranWords: store.totalMorphWords,
    totalMorphSegments: store.totalMorphSegments,
    goldTreebankAyahs: store.goldAyahCount,
    goldTreebankSurahs: store.goldSurahs.size,
    goldTreebankCoveragePct: Number(((store.goldAyahCount / 6236) * 100).toFixed(1)),
    eqtbAyahs: store.eqtbAyahCount,
    eqtbSurahs: store.eqtbSurahs.size,
    eqtbCoveragePct: Number(((store.eqtbAyahCount / 6236) * 100).toFixed(1)),
    goldCoveredRanges: [
      {
        range: 'Surahs 1–8',
        status: 'Quranic Arabic Corpus v2.0 (Gold Treebank)',
        ayahs: 1168,
        source: 'qac-gold-treebank',
      },
      {
        range: 'Surah 9 (1–91)',
        status: 'Quranic Arabic Corpus v2.0 (Gold Treebank)',
        ayahs: 91,
        source: 'qac-gold-treebank',
      },
      {
        range: 'Surah 9 (92–129) & Surahs 10–58',
        status: `Extended Quranic Treebank — NoorBayan EQTB (${totalCovered === 6236 ? '100%' : ''} Dataset-Backed)`,
        ayahs: store.eqtbAyahCount,
        source: 'eqtb-noorbayan',
      },
      {
        range: 'Surahs 59–114',
        status: 'Quranic Arabic Corpus v2.0 (Gold Treebank)',
        ayahs: 1177,
        source: 'qac-gold-treebank',
      },
    ],
    irabCoveredAyahs: store.irabByAyah.size,
  };
}

const ARABIC_TO_BUCKWALTER_MAP: Record<string, string> = {
  'ا': 'A',
  'أ': 'A',
  'إ': 'A',
  'آ': 'A',
  'ٱ': 'A',
  'ء': 'A',
  'ؤ': 'A',
  'ئ': 'A',
  'ب': 'b',
  'ت': 't',
  'ث': 'v',
  'ج': 'j',
  'ح': 'H',
  'خ': 'x',
  'د': 'd',
  'ذ': '*',
  'ر': 'r',
  'ز': 'z',
  'س': 's',
  'ش': '$',
  'ص': 'S',
  'ض': 'D',
  'ط': 'T',
  'ظ': 'Z',
  'ع': 'E',
  'غ': 'g',
  'ف': 'f',
  'ق': 'q',
  'ك': 'k',
  'ل': 'l',
  'م': 'm',
  'ن': 'n',
  'ه': 'h',
  'ة': 'h',
  'و': 'w',
  'ي': 'y',
  'ى': 'y',
};

export function arabicRootToBuckwalter(rootArabic: string): string {
  const cleaned = rootArabic.replace(/[\s\u0640\u064B-\u065F\u0670]/g, '');
  let out = '';
  for (const ch of cleaned) {
    out += ARABIC_TO_BUCKWALTER_MAP[ch] || '';
  }
  return out;
}

export interface WordRootOccurrence {
  location: string;
  surah: number;
  ayah: number;
  wordIndex: number;
  transliteration?: string;
  translation: string;
  morphLabel?: string;
  beforeArabic: string;
  targetArabic: string;
  afterArabic: string;
}

export interface WordRootSection {
  heading: string;
  formLabel: string;
  meaning?: string;
  pastFormAr?: string;
  presentFormAr?: string;
  singularAr?: string;
  pluralAr?: string;
  meaningVariants?: string[];
  occurrences: WordRootOccurrence[];
}

export interface WordRootSegmentSummary {
  arabic: string;
  pos: string;
  posLabel: string;
  posArabic: string;
  role: 'PREFIX' | 'STEM' | 'SUFFIX';
  englishDescription: string;
  root?: string;
  lemma?: string;
  verbForm?: string;
  grammarTags: string[];
}

export interface WordRootConcordancePayload {
  surah: number;
  ayah: number;
  wordIndex: number;
  location: string;
  arabicWord: string;
  rootArabic: string | null;
  buckwalterRoot: string | null;
  lemmaArabic?: string | null;
  posLabel?: string;
  posArabic?: string;
  isParticle?: boolean;
  verbForm?: string | null;
  grammarSummaryEn?: string;
  grammarSummaryAr?: string;
  segments?: WordRootSegmentSummary[];
  particleMeaningAr?: string;
  particleMeaningEn?: string;
  rootCoreMeaning?: string;
  wbwTranslation?: string;
  transliteration?: string;
  summary: string;
  derivedForms: string[];
  totalOccurrences: number;
  sections: WordRootSection[];
  source: 'corpus-dictionary' | 'local-morphology' | 'no-root';
}

function normalizeIrabTerms(input: string): string {
  if (!input) return input;
  return input
    .replace(/\bnominative\b/gi, 'مرفوع')
    .replace(/\baccusative\b/gi, 'منصوب')
    .replace(/\bgenitive\b/gi, 'مجرور')
    .replace(/\bjussive\b/gi, 'مجزوم')
    .replace(/\bsubjunctive\b/gi, 'منصوب')
    .replace(/\bindicative\b/gi, 'مرفوع')
    .replace(/\bnominal sentence\b/gi, 'جملة اسمية')
    .replace(/\bnominal\b/gi, 'اسمي');
}

function normalizeRootChars(s: string): string {
  return s
    .replace(/[\s\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآءؤئٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

function verifyQacSummaryMatchesRoot(summaryText: string, expectedRootArabic: string): boolean {
  if (!expectedRootArabic) return true;
  const expectedNorm = normalizeRootChars(expectedRootArabic);
  if (!expectedNorm) return true;

  // Reject proper-noun fallback pages (like "The proper noun ādam (آدَم)") when we queried a root
  const parenMatches = summaryText.match(/\(([\u0600-\u06FF\s\u064B-\u065F\u0670]+)\)/g) || [];
  for (const pm of parenMatches) {
    const inside = normalizeRootChars(pm.slice(1, -1));
    if (inside === expectedNorm) return true;
  }
  return false;
}

function cleanGlossDisplay(raw: string): string {
  return raw
    .replace(/^"+|"+$/g, '')
    .replace(/[\s,;:.]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function lookupWordWbwGloss(
  surah: number,
  ayah: number,
  wordIndex: number
): { phonetic: string; trans: string } | undefined {
  return store.wbwGlossByWord.get(`${surah}:${ayah}:${wordIndex}`);
}

export async function getAyahUthmaniFallback(surah: number, ayah: number): Promise<string> {
  await ensureQuranLinguisticsLoaded();
  const words = parseAyahMorphologyOnDemand(`${surah}:${ayah}`);
  return words.map((w) => w.arabicFull).join(' ');
}

function toThirdPersonImpf(rawStem: string): string {
  const s = rawStem.trim();
  if (!s) return s;
  const firstBare = stripArabicDiacritics(s[0]);
  if (firstBare === 'ي') return s;
  if (firstBare === 'ن' || firstBare === 'ت' || firstBare === 'ا' || firstBare === 'أ') {
    const hasPrefixVowel = /[\u064E-\u0650]/.test(s[1] || '');
    return `ي${hasPrefixVowel ? s.slice(1) : s.slice(1)}`;
  }
  return s;
}

function normalizeVerbPastLemma(lemma: string, verbForm?: string, rootArabic?: string | null): string | undefined {
  const l = lemma.trim();
  if (!l) return undefined;
  const bare = stripArabicDiacritics(l);
  const r = (rootArabic || '').trim();

  // Form X / IV hollow imperfect lemmas like اسْتَعِينُ
  if (verbForm === '10' && /^است.ي.$/.test(bare)) {
    return `اِسْتَ${bare[3]}َا${bare[5]}َ`;
  }
  if (verbForm === '4' && /^أ.ي.$/.test(bare)) {
    return `أَ${bare[1]}َا${bare[3]}َ`;
  }

  // Strip feminine 3FS suffix FIRST (before rejecting أُ... passive pasts like أُمْطِرَتْ / أُجِيبَتْ)
  if ((l.endsWith('تْ') || l.endsWith('ت')) && !r.endsWith('ت')) {
    const stripped = l.replace(/[\u064e\u064f\u0650\u0652]*تْ?$/, '');
    const sb = stripArabicDiacritics(stripped);
    const hasShadda = /\u0651/.test(stripped.slice(-2));
    // Defective root ending in و or ي where final weak letter was elided before تْ (أَغْنَتْ -> أَغْنى, بَكَتْ -> بَكى, قَسَتْ -> قَسا)
    if (r.length >= 3 && (r.endsWith('و') || r.endsWith('ي'))) {
      const r2 = r[r.length - 2];
      const lastBare = sb[sb.length - 1];
      if (lastBare === r2 || (sb.length === 2 && !hasShadda)) {
        if (verbForm && verbForm !== '1') {
          return `${stripped}ى`;
        }
        return `${stripped}${r.endsWith('ي') ? 'ى' : 'ا'}`;
      }
    }
    if (hasShadda || sb.length >= 3) {
      return `${stripped}\u064e`;
    }
  }

  // Reject imperfect-shaped lemmas (e.g., يُوقِنُ, نُقَدِّسُ, تَسُرُّ, يَصِلُ, يَتَفَجَّرُ, أُغْرِقُ)
  if (/^[ينتأ]\u064f/.test(l)) return undefined;
  if ((verbForm === '5' || verbForm === '6') && /^[ينتأ]ت/.test(bare)) return undefined;
  if (verbForm !== '5' && verbForm !== '6') {
    const startsWithRoot1 = r.length > 0 && bare[0] === r[0];
    if (!startsWithRoot1 && /^[ينت]/.test(bare)) {
      return undefined;
    }
    if (startsWithRoot1 && /^[ينتأ]/.test(bare) && bare.length >= 4 && bare[1] === r[0] && l.endsWith('\u064f')) {
      return undefined;
    }
  }

  // Replace trailing damma on truncated plural past stems (عَقَلُ -> عَقَلَ, أَفْسَدُ -> أَفْسَدَ, لَقُ -> لَقِيَ)
  if (l.endsWith('\u064f')) {
    if (bare.length === 2 && (r.endsWith('ي') || r.endsWith('و'))) {
      return `${l.slice(0, -1)}${r.endsWith('ي') ? 'ِيَ' : 'َا'}`;
    }
    if (bare.length >= 3) {
      return `${l.slice(0, -1)}\u064e`;
    }
    return undefined;
  }

  return l;
}

function extractTopMeaningVariants(occurrences: WordRootOccurrence[], maxItems = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const occ of occurrences) {
    const cleaned = cleanGlossDisplay(occ.translation || '')
      .replace(/^\((?:and|then|so|for|in|of|to|the|with|by)\)\s+/i, '')
      .trim();
    if (!cleaned || cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseMorphLookupMap(ayahKey: string): Map<number, WordMorphology> {
  const words = parseAyahMorphologyOnDemand(ayahKey);
  const m = new Map<number, WordMorphology>();
  for (const w of words) m.set(w.wordIndex, w);
  return m;
}

function enrichVerbAndNounMetadataForSections(sections: WordRootSection[]): void {
  const ayahMorphCache = new Map<string, Map<number, WordMorphology>>();
  const getWordMorph = (s: number, a: number, wi: number): WordMorphology | undefined => {
    const ak = `${s}:${a}`;
    let map = ayahMorphCache.get(ak);
    if (!map) {
      map = parseMorphLookupMap(ak);
      ayahMorphCache.set(ak, map);
    }
    return map.get(wi);
  };

  for (const sec of sections) {
    let pastFormAr: string | undefined;
    let presentFormAr: string | undefined;
    let singularAr: string | undefined;
    let pluralAr: string | undefined;
    let firstVerbLemma: string | undefined;
    let firstVerbForm: string | undefined;
    let firstVerbRoot: string | undefined;

    for (const occ of sec.occurrences) {
      const wm = getWordMorph(occ.surah, occ.ayah, occ.wordIndex);
      const stem = wm?.segments.find((s) => s.role === 'STEM') || wm?.segments[0];
      if (!occ.morphLabel && stem?.englishDescription) {
        occ.morphLabel = normalizeIrabTerms(stem.englishDescription);
      }

      if (stem?.pos === 'V') {
        if (!firstVerbLemma && stem.lemma) firstVerbLemma = stem.lemma;
        if (!firstVerbForm && stem.verbForm) firstVerbForm = stem.verbForm;
        if (!firstVerbRoot && stem.root) firstVerbRoot = stem.root;
        if (stem.aspect === 'PERF' && !pastFormAr) {
          if (stem.person === '3' && stem.gender === 'M' && stem.number === 'S') {
            pastFormAr = stem.arabic;
          }
        } else if (stem.aspect === 'IMPF') {
          if (stem.person === '3' && stem.gender === 'M' && stem.number === 'S') {
            presentFormAr = stem.arabic;
          } else if (!presentFormAr && stem.arabic && !['P', 'D'].includes(stem.number || '')) {
            presentFormAr = toThirdPersonImpf(stem.arabic);
          } else if (!presentFormAr && stem.arabic && stem.person === '1' && stem.number === 'P') {
            presentFormAr = toThirdPersonImpf(stem.arabic);
          }
        }
      } else if (stem && ['N', 'PN', 'ADJ'].includes(stem.pos)) {
        if (!singularAr && (stem.number === 'S' || stem.lemma)) {
          singularAr = stem.number === 'S' && !wm?.segments.some((x) => x.pos === 'DET')
            ? stem.arabic
            : stem.lemma || stem.arabic;
        }
        if (!pluralAr && stem.number === 'P') {
          pluralAr = stem.arabic;
        }
      }
    }

    if (firstVerbLemma && !pastFormAr) {
      pastFormAr = normalizeVerbPastLemma(firstVerbLemma, firstVerbForm, firstVerbRoot);
    }
    if (pastFormAr) {
      sec.pastFormAr = pastFormAr;
    } else {
      delete sec.pastFormAr;
    }
    if (presentFormAr) {
      sec.presentFormAr = presentFormAr;
    } else {
      delete sec.presentFormAr;
    }
    if (singularAr && !sec.singularAr) sec.singularAr = singularAr;
    if (pluralAr && !sec.pluralAr && pluralAr !== singularAr) sec.pluralAr = pluralAr;
    if (!sec.meaningVariants || sec.meaningVariants.length === 0) {
      sec.meaningVariants = extractTopMeaningVariants(sec.occurrences, 5);
    }
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSectionHeadingParts(heading: string): { formLabel: string; meaning?: string } {
  const dashIdx = heading.indexOf(' -');
  if (dashIdx >= 0) {
    return {
      formLabel: heading.slice(0, dashIdx).trim(),
      meaning: heading.slice(dashIdx + 2).replace(/^-+/, '').trim() || undefined,
    };
  }
  return { formLabel: heading.trim() };
}

function parseQacDictionaryHtml(
  html: string,
  expectedRootArabic: string
): {
  rootArabic: string;
  summary: string;
  derivedForms: string[];
  sections: WordRootSection[];
  totalOccurrences: number;
} | null {
  const dsmMatch = html.match(/<p class="dsm">([\s\S]*?)<\/p>/i);
  if (!dsmMatch) return null;

  const summary = stripTags(dsmMatch[1]);
  if (!verifyQacSummaryMatchesRoot(summary, expectedRootArabic)) {
    return null;
  }

  const derivedForms: string[] = [];
  const alsoMatch = html.match(/<ul class="also">([\s\S]*?)<\/ul>/i);
  if (alsoMatch) {
    const liRegex = /<li>([\s\S]*?)<\/li>/gi;
    let liMatch: RegExpExecArray | null;
    while ((liMatch = liRegex.exec(alsoMatch[1])) !== null) {
      const txt = stripTags(liMatch[1]);
      if (txt) derivedForms.push(normalizeIrabTerms(txt));
    }
  }

  const sections: WordRootSection[] = [];
  let currentSection: WordRootSection | null = null;
  const blockRegex = /<h4 class="dxe">([\s\S]*?)<\/h4>|<table class="taf"[^>]*>([\s\S]*?)<\/table>/gi;
  let bMatch: RegExpExecArray | null;

  while ((bMatch = blockRegex.exec(html)) !== null) {
    if (bMatch[1] !== undefined) {
      const heading = stripTags(bMatch[1]);
      const { formLabel, meaning } = parseSectionHeadingParts(heading);
      currentSection = {
        heading,
        formLabel: normalizeIrabTerms(formLabel),
        meaning,
        occurrences: [],
      };
      sections.push(currentSection);
    } else if (bMatch[2] !== undefined) {
      if (!currentSection) {
        currentSection = {
          heading: 'Occurrences',
          formLabel: 'Occurrences',
          occurrences: [],
        };
        sections.push(currentSection);
      }

      const rowRegex =
        /<tr>\s*<td class="c1">([\s\S]*?)<\/td>\s*<td class="c2">([\s\S]*?)<\/td>\s*<td class="c3">([\s\S]*?)<\/td>\s*<\/tr>/gi;
      let rMatch: RegExpExecArray | null;
      while ((rMatch = rowRegex.exec(bMatch[2])) !== null) {
        const c1 = rMatch[1];
        const c2 = rMatch[2];
        const c3 = rMatch[3];

        const locMatch = c1.match(/\((\d+):(\d+):(\d+)\)/);
        if (!locMatch) continue;
        const surah = Number(locMatch[1]);
        const ayah = Number(locMatch[2]);
        const wordIndex = Number(locMatch[3]);
        const translitMatch = c1.match(/<i class="ab">([\s\S]*?)<\/i>/i);
        const rawGloss = stripTags(c2);
        const localWbw = lookupWordWbwGloss(surah, ayah, wordIndex);
        const transliteration = (translitMatch ? stripTags(translitMatch[1]) : undefined) || localWbw?.phonetic;
        const translation = normalizeIrabTerms(localWbw?.trans || rawGloss || '');

        const targetMatch = c3.match(/<span class="auu">([\s\S]*?)<\/span>/i);
        let beforeArabic = '';
        let targetArabic = '';
        let afterArabic = '';
        if (targetMatch && targetMatch.index !== undefined) {
          beforeArabic = stripTags(c3.slice(0, targetMatch.index));
          targetArabic = stripTags(targetMatch[1]);
          afterArabic = stripTags(c3.slice(targetMatch.index + targetMatch[0].length));
        } else {
          targetArabic = stripTags(c3);
        }

        currentSection.occurrences.push({
          location: `${surah}:${ayah}:${wordIndex}`,
          surah,
          ayah,
          wordIndex,
          transliteration,
          translation: translation || rawGloss,
          beforeArabic,
          targetArabic,
          afterArabic,
        });
      }
    }
  }

  const totalOccurrences = sections.reduce((sum, sec) => sum + sec.occurrences.length, 0);
  if (sections.length === 0) return null;

  return { rootArabic: expectedRootArabic, summary, derivedForms, sections, totalOccurrences };
}

async function fetchCachedQacDictionary(bwRoot: string, expectedRootArabic: string) {
  if (!bwRoot || !expectedRootArabic) return null;
  const rootDictDir = path.join(getCacheDir(), 'root-dict');
  if (!fs.existsSync(rootDictDir)) {
    fs.mkdirSync(rootDictDir, { recursive: true });
  }
  const safeName = encodeURIComponent(bwRoot).replace(/%/g, '_');
  const cacheFile = path.join(rootDictDir, `${safeName}.json`);
  if (fs.existsSync(cacheFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as {
        rootArabic?: string;
        summary: string;
        derivedForms: string[];
        sections: WordRootSection[];
        totalOccurrences: number;
      };
      if (verifyQacSummaryMatchesRoot(parsed.summary || '', expectedRootArabic)) {
        enrichVerbAndNounMetadataForSections(parsed.sections);
        return parsed;
      }
      try {
        fs.unlinkSync(cacheFile);
      } catch {
        // ignore delete failure
      }
    } catch {
      // re-fetch if corrupted
    }
  }

  try {
    const res = await fetch(
      `https://corpus.quran.com/qurandictionary.jsp?q=${encodeURIComponent(bwRoot)}`,
      { signal: AbortSignal.timeout(12000) }
    );
    if (!res.ok) return null;
    const html = await res.text();
    const parsed = parseQacDictionaryHtml(html, expectedRootArabic);
    if (!parsed) return null;
    enrichVerbAndNounMetadataForSections(parsed.sections);
    try {
      fs.writeFileSync(cacheFile, JSON.stringify(parsed), 'utf-8');
    } catch {
      // ignore disk write issues
    }
    return parsed;
  } catch {
    return null;
  }
}

function buildRootCoreMeaning(rootArabic: string, sections: WordRootSection[]): string | undefined {
  const snippets: string[] = [];
  for (const sec of sections.slice(0, 6)) {
    const m = sec.meaning || sec.meaningVariants?.slice(0, 3).join(', ');
    if (m) {
      const formPart =
        sec.presentFormAr || sec.pastFormAr
          ? [sec.presentFormAr, sec.pastFormAr].filter(Boolean).join(' / ')
          : sec.singularAr || sec.pluralAr
          ? [sec.singularAr, sec.pluralAr].filter(Boolean).join(' / ')
          : sec.formLabel;
      snippets.push(`${formPart}: ${m}`);
    }
  }
  if (snippets.length === 0) return undefined;
  const spaced = rootArabic.split('').join(' ');
  return `Root (${spaced}) — Contextual meanings across Quranic forms: ${snippets.join(' · ')}`;
}

function buildLocalRootConcordance(rootArabic: string): {
  summary: string;
  rootCoreMeaning?: string;
  derivedForms: string[];
  sections: WordRootSection[];
  totalOccurrences: number;
} {
  const needle = `ROOT:${rootArabic}`;
  const sectionMap = new Map<string, WordRootOccurrence[]>();
  const seenWords = new Set<string>();

  for (const [ayahKey, lines] of store.rawMorphByAyah.entries()) {
    let hasMatch = false;
    for (const l of lines) {
      if (l.includes(needle)) {
        hasMatch = true;
        break;
      }
    }
    if (!hasMatch) continue;

    const words = parseAyahMorphologyOnDemand(ayahKey);
    for (let idx = 0; idx < words.length; idx++) {
      const w = words[idx];
      if (w.root !== rootArabic) continue;
      if (seenWords.has(w.location)) continue;
      seenWords.add(w.location);

      const stem = w.segments.find((s) => s.role === 'STEM') || w.segments[0];
      let formTag = w.primaryPosLabel;
      if (stem?.pos === 'V') {
        const roman: Record<string, string> = {
          '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V',
          '6': 'VI', '7': 'VII', '8': 'VIII', '9': 'IX', '10': 'X',
        };
        const vf = stem.verbForm || '1';
        formTag = `Form ${roman[vf] || vf} Verb (${stem.lemma || 'فعل'})`;
      } else if (stem?.derivation === 'ACT_PCPL') {
        formTag = 'Active Participle (اسم فاعل)';
      } else if (stem?.derivation === 'PASS_PCPL') {
        formTag = 'Passive Participle (اسم مفعول)';
      } else if (stem?.derivation === 'VN') {
        formTag = 'Verbal Noun (مصدر)';
      } else if (stem?.posArabic) {
        formTag = `${w.primaryPosLabel} (${stem.posArabic})`;
      }

      const wbw = lookupWordWbwGloss(w.surah, w.ayah, w.wordIndex);
      const beforeWords = words.slice(Math.max(0, idx - 3), idx).map((x) => x.arabicFull).join(' ');
      const afterWords = words.slice(idx + 1, idx + 4).map((x) => x.arabicFull).join(' ');

      const occ: WordRootOccurrence = {
        location: w.location,
        surah: w.surah,
        ayah: w.ayah,
        wordIndex: w.wordIndex,
        transliteration: wbw?.phonetic,
        translation: wbw?.trans || normalizeIrabTerms(stem?.englishDescription || w.primaryPosLabel),
        morphLabel: normalizeIrabTerms(stem?.englishDescription || w.primaryPosLabel),
        beforeArabic: beforeWords,
        targetArabic: w.arabicFull,
        afterArabic: afterWords,
      };

      const bucket = sectionMap.get(formTag);
      if (bucket) bucket.push(occ);
      else sectionMap.set(formTag, [occ]);
    }
  }

  const sections: WordRootSection[] = [];
  const derivedForms: string[] = [];
  for (const [formLabel, occurrences] of sectionMap.entries()) {
    sections.push({
      heading: formLabel,
      formLabel,
      occurrences,
    });
    derivedForms.push(`${occurrences.length}× as ${formLabel}`);
  }

  enrichVerbAndNounMetadataForSections(sections);
  const rootCoreMeaning = buildRootCoreMeaning(rootArabic, sections);
  const totalOccurrences = seenWords.size;
  const rootSpaced = rootArabic.split('').join(' ');
  return {
    summary: `The root (${rootSpaced}) appears ${totalOccurrences.toLocaleString()} times across the Quran in ${sections.length} morphological form(s).`,
    rootCoreMeaning,
    derivedForms,
    sections,
    totalOccurrences,
  };
}

function stripArabicDiacritics(s: string): string {
  return s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '');
}

const PRON_DEM_REL_LEXICON: Record<string, { ar: string; en: string }> = {
  PRON: {
    ar: 'ضمير (منفصل أو متصل) يدل على المتكلم أو المخاطب أو الغائب في السياق القرآني.',
    en: 'Arabic pronoun (detached or attached) referring to 1st, 2nd, or 3rd person.',
  },
  DEM: {
    ar: 'اسم إشارة يُشار به إلى القريب أو البعيد (مثل: هذا، ذلك، أولئك، تلك).',
    en: 'Demonstrative noun ("this, that, these, those") pointing to an entity or concept.',
  },
  REL: {
    ar: 'اسم موصول يربط جملة الصلة بما قبله (مثل: الَّذِي، الَّتِي، الَّذِينَ، مَا، مَنْ).',
    en: 'Relative pronoun/noun ("who, whom, which, that which, whoever").',
  },
};

function buildLocalLemmaOrParticleConcordance(clickedWord: WordMorphology | undefined): {
  summary: string;
  isParticle: boolean;
  particleMeaningAr?: string;
  particleMeaningEn?: string;
  derivedForms: string[];
  sections: WordRootSection[];
  totalOccurrences: number;
} {
  if (!clickedWord || clickedWord.segments.length === 0) {
    return {
      summary: 'No occurrences found in local morphology.',
      isParticle: false,
      derivedForms: [],
      sections: [],
      totalOccurrences: 0,
    };
  }

  const stemSeg = clickedWord.segments.find((s) => s.role === 'STEM');
  const coreSeg =
    stemSeg ||
    clickedWord.segments.find(
      (s) => s.pos !== 'DET' && s.pos !== 'CONJ' && s.pos !== 'REM' && s.pos !== 'SUP'
    ) ||
    clickedWord.segments.find((s) => s.pos !== 'DET') ||
    clickedWord.segments[0];

  const targetLemma = (coreSeg?.lemma || clickedWord.lemma || '').trim();
  const targetPos = coreSeg?.pos || clickedWord.primaryPos;
  const targetIsParticle = isParticlePos(targetPos);
  const lex = lookupParticleLexicon(targetPos, targetLemma);
  const pronLex = PRON_DEM_REL_LEXICON[targetPos];

  const needleLem = targetLemma ? `LEM:${targetLemma}` : '';
  const normTargetAr = stripArabicDiacritics(coreSeg?.arabic || clickedWord.arabicFull);

  const sectionMap = new Map<
    string,
    {
      formLabel: string;
      meaning: string;
      totalCount: number;
      occurrences: WordRootOccurrence[];
    }
  >();
  let grandTotal = 0;
  const MAX_OCC_PER_SECTION = 120;

  for (const [ayahKey, lines] of store.rawMorphByAyah.entries()) {
    let quickHit = false;
    if (needleLem) {
      for (const l of lines) {
        if (l.includes(needleLem)) {
          quickHit = true;
          break;
        }
      }
    } else {
      for (const l of lines) {
        if (l.includes(`\t${targetPos}\t`) || l.includes(`|${targetPos}|`) || l.includes(`|${targetPos}\t`)) {
          quickHit = true;
          break;
        }
      }
    }
    if (!quickHit) continue;

    const words = parseAyahMorphologyOnDemand(ayahKey);
    for (let idx = 0; idx < words.length; idx++) {
      const w = words[idx];
      const matchingSeg = w.segments.find((s) => {
        if (s.pos === 'DET') return false;
        if (needleLem) {
          return s.lemma === targetLemma;
        }
        return s.pos === targetPos && stripArabicDiacritics(s.arabic) === normTargetAr;
      });
      if (!matchingSeg) continue;

      grandTotal++;
      const roleLex = lookupParticleLexicon(matchingSeg.pos, matchingSeg.lemma || targetLemma);
      const roleLabel = `${matchingSeg.posArabic} · ${matchingSeg.posLabel}`;
      const roleMeaning =
        PRON_DEM_REL_LEXICON[matchingSeg.pos]?.en || roleLex.meaningEn || matchingSeg.englishDescription || '';

      let bucket = sectionMap.get(roleLabel);
      if (!bucket) {
        bucket = {
          formLabel: roleLabel,
          meaning: roleMeaning,
          totalCount: 0,
          occurrences: [],
        };
        sectionMap.set(roleLabel, bucket);
      }
      bucket.totalCount++;

      if (bucket.occurrences.length < MAX_OCC_PER_SECTION) {
        const wbw = lookupWordWbwGloss(w.surah, w.ayah, w.wordIndex);
        const beforeWords = words.slice(Math.max(0, idx - 3), idx).map((x) => x.arabicFull).join(' ');
        const afterWords = words.slice(idx + 1, idx + 4).map((x) => x.arabicFull).join(' ');
        bucket.occurrences.push({
          location: w.location,
          surah: w.surah,
          ayah: w.ayah,
          wordIndex: w.wordIndex,
          transliteration: wbw?.phonetic,
          translation: wbw?.trans || roleLex.meaningEn || normalizeIrabTerms(matchingSeg.englishDescription || matchingSeg.posLabel),
          morphLabel: normalizeIrabTerms(matchingSeg.englishDescription || matchingSeg.posLabel),
          beforeArabic: beforeWords,
          targetArabic: w.arabicFull,
          afterArabic: afterWords,
        });
      }
    }
  }

  const sortedBuckets = Array.from(sectionMap.values()).sort((a, b) => b.totalCount - a.totalCount);
  const sections: WordRootSection[] = sortedBuckets.map((b) => ({
    heading: `${b.formLabel} (${b.totalCount.toLocaleString()}×)`,
    formLabel: b.formLabel,
    meaning: b.meaning,
    occurrences: b.occurrences,
  }));
  enrichVerbAndNounMetadataForSections(sections);

  const derivedForms = sortedBuckets.map((b) => `${b.totalCount.toLocaleString()}× · ${b.formLabel}`);
  const particleMeaningAr = pronLex ? pronLex.ar : lex.meaningAr;
  const particleMeaningEn = pronLex ? pronLex.en : lex.meaningEn;
  const displayToken = targetLemma || coreSeg?.arabic || clickedWord.arabicFull;

  return {
    summary: `«${displayToken}» appears ${grandTotal.toLocaleString()} times across the Quran (${sortedBuckets.length} grammatical usage${sortedBuckets.length === 1 ? '' : 's'}). Meaning: ${particleMeaningEn}`,
    isParticle: targetIsParticle,
    particleMeaningAr,
    particleMeaningEn,
    derivedForms,
    sections,
    totalOccurrences: grandTotal,
  };
}

export async function getWordRootConcordance(
  surah: number,
  ayah: number,
  wordIndex: number,
  rootOverride?: string
): Promise<WordRootConcordancePayload> {
  await ensureQuranLinguisticsLoaded();
  const ayahKey = `${surah}:${ayah}`;
  const words = parseAyahMorphologyOnDemand(ayahKey);
  const clickedWord = words.find((w) => w.wordIndex === wordIndex) || words[wordIndex - 1];
  const stemSeg =
    clickedWord?.segments.find((s) => s.role === 'STEM') ||
    clickedWord?.segments.find(
      (s) => s.pos !== 'DET' && s.pos !== 'CONJ' && s.pos !== 'REM' && s.pos !== 'SUP'
    ) ||
    clickedWord?.segments[0];

  const segmentsSummary: WordRootSegmentSummary[] = (clickedWord?.segments || []).map((s) => ({
    arabic: s.arabic,
    pos: s.pos,
    posLabel: s.posLabel,
    posArabic: s.posArabic,
    role: s.role,
    englishDescription: normalizeIrabTerms(s.englishDescription || s.posLabel),
    root: s.root,
    lemma: s.lemma,
    verbForm: s.verbForm,
    grammarTags: s.grammarTags,
  }));

  const fullGrammarEn =
    segmentsSummary
      .map((s) => s.englishDescription)
      .filter(Boolean)
      .join(' + ') || normalizeIrabTerms(stemSeg?.englishDescription || '');

  const formRomanMap: Record<string, string> = {
    '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V', '6': 'VI',
    '7': 'VII', '8': 'VIII', '9': 'IX', '10': 'X', '11': 'XI', '12': 'XII',
  };
  const rawVerbForm = stemSeg?.verbForm || clickedWord?.segments.find((s) => s.verbForm)?.verbForm || null;
  const verbForm = rawVerbForm ? `Form ${formRomanMap[rawVerbForm] || rawVerbForm}` : null;

  const rootArabic = (rootOverride?.trim() || clickedWord?.root || null) as string | null;
  const bwRoot = rootArabic ? arabicRootToBuckwalter(rootArabic) : null;
  const localWbw = store.wbwGlossByWord.get(`${surah}:${ayah}:${wordIndex}`);

  if (!rootArabic) {
    const particleConcordance = buildLocalLemmaOrParticleConcordance(clickedWord);
    return {
      surah,
      ayah,
      wordIndex,
      location: clickedWord?.location || `${surah}:${ayah}:${wordIndex}`,
      arabicWord: clickedWord?.arabicFull || '',
      rootArabic: null,
      buckwalterRoot: null,
      lemmaArabic: stemSeg?.lemma || clickedWord?.lemma || null,
      posLabel: stemSeg?.posLabel || clickedWord?.primaryPosLabel,
      posArabic: stemSeg?.posArabic,
      isParticle: particleConcordance.isParticle,
      verbForm,
      grammarSummaryEn: fullGrammarEn,
      grammarSummaryAr: clickedWord?.corpusArabicLine,
      segments: segmentsSummary,
      particleMeaningAr: particleConcordance.particleMeaningAr,
      particleMeaningEn: particleConcordance.particleMeaningEn,
      wbwTranslation: localWbw?.trans || '',
      transliteration: localWbw?.phonetic || '',
      summary: particleConcordance.summary,
      derivedForms: particleConcordance.derivedForms,
      totalOccurrences: particleConcordance.totalOccurrences,
      sections: particleConcordance.sections,
      source: 'local-morphology',
    };
  }

  const qacData = bwRoot ? await fetchCachedQacDictionary(bwRoot, rootArabic) : null;
  if (qacData) {
    const rootCoreMeaning = buildRootCoreMeaning(rootArabic, qacData.sections);
    return {
      surah,
      ayah,
      wordIndex,
      location: clickedWord?.location || `${surah}:${ayah}:${wordIndex}`,
      arabicWord: clickedWord?.arabicFull || '',
      rootArabic,
      buckwalterRoot: bwRoot,
      lemmaArabic: clickedWord?.lemma || stemSeg?.lemma || null,
      posLabel: clickedWord?.primaryPosLabel,
      posArabic: stemSeg?.posArabic,
      isParticle: false,
      verbForm,
      grammarSummaryEn: fullGrammarEn,
      grammarSummaryAr: clickedWord?.corpusArabicLine,
      segments: segmentsSummary,
      rootCoreMeaning,
      wbwTranslation: localWbw?.trans || '',
      transliteration: localWbw?.phonetic || '',
      summary: qacData.summary,
      derivedForms: qacData.derivedForms,
      totalOccurrences: qacData.totalOccurrences,
      sections: qacData.sections,
      source: 'corpus-dictionary',
    };
  }

  const localData = buildLocalRootConcordance(rootArabic);
  return {
    surah,
    ayah,
    wordIndex,
    location: clickedWord?.location || `${surah}:${ayah}:${wordIndex}`,
    arabicWord: clickedWord?.arabicFull || '',
    rootArabic,
    buckwalterRoot: bwRoot,
    lemmaArabic: clickedWord?.lemma || stemSeg?.lemma || null,
    posLabel: clickedWord?.primaryPosLabel,
    posArabic: stemSeg?.posArabic,
    isParticle: false,
    verbForm,
    grammarSummaryEn: fullGrammarEn,
    grammarSummaryAr: clickedWord?.corpusArabicLine,
    segments: segmentsSummary,
    rootCoreMeaning: localData.rootCoreMeaning,
    wbwTranslation: localWbw?.trans || '',
    transliteration: localWbw?.phonetic || '',
    summary: localData.summary,
    derivedForms: localData.derivedForms,
    totalOccurrences: localData.totalOccurrences,
    sections: localData.sections,
    source: 'local-morphology',
  };
}

// ============================================================================
// Full Quran Vocabulary Index (Particles, Verbs I-X, Nouns by Type, Roots)
// ============================================================================

export type NounVocabCategory =
  | 'ADJ'
  | 'ACT_PCPL'
  | 'PASS_PCPL'
  | 'VN'
  | 'LOC'
  | 'T'
  | 'PN'
  | 'PRON'
  | 'DEM'
  | 'REL'
  | 'N';

export interface VocabParticleItem {
  key: string;
  pos: string;
  posArabic: string;
  posLabel: string;
  lemma: string;
  arabicSample: string;
  count: number;
  categoryKey: string;
  categoryAr: string;
  categoryEn: string;
  meaningAr: string;
  meaningEn: string;
  sampleLocation: string;
}

export interface VocabVerbItem {
  key: string;
  lemma: string;
  rootArabic: string | null;
  verbForm: string; // '1'..'10'
  arabicSample: string;
  pastFormAr?: string;
  presentFormAr?: string;
  meaningSummary?: string;
  count: number;
  voices: Array<'ACT' | 'PASS'>;
  aspects: Array<'PERF' | 'IMPF' | 'IMPV'>;
  comboCounts: Record<string, number>; // e.g. 'ACT:PERF': 12
  sampleLocation: string;
}

export interface VocabNounItem {
  key: string;
  category: NounVocabCategory;
  categoryAr: string;
  categoryEn: string;
  lemma: string;
  rootArabic: string | null;
  arabicSample: string;
  singularAr?: string;
  pluralAr?: string;
  meaningSummary?: string;
  count: number;
  sampleLocation: string;
}

export interface VocabRootItem {
  rootArabic: string;
  spacedRoot: string;
  totalCount: number;
  verbCount: number;
  nounCount: number;
  topForms: string[];
  sampleLocation: string;
}

export interface VocabularyCatalogPayload {
  summary: {
    particleTypes: number;
    particleOccurrences: number;
    verbLemmas: number;
    verbOccurrences: number;
    nounLemmas: number;
    nounOccurrences: number;
    rootCount: number;
  };
  particles: VocabParticleItem[];
  verbFormStats: Array<{
    form: string;
    total: number;
    combos: Record<string, number>;
  }>;
  verbs: VocabVerbItem[];
  nounCategoryCounts: Record<NounVocabCategory, { count: number; uniqueLemmas: number }>;
  nouns: VocabNounItem[];
  roots: VocabRootItem[];
}

const NOUN_CATEGORY_LABELS: Record<NounVocabCategory, { ar: string; en: string }> = {
  ADJ: { ar: 'الصفة', en: 'Adjective' },
  ACT_PCPL: { ar: 'اسم فاعل', en: 'Active Participle' },
  PASS_PCPL: { ar: 'اسم مفعول', en: 'Passive Participle' },
  VN: { ar: 'مصدر', en: 'Verbal Noun' },
  LOC: { ar: 'ظرف مكان', en: 'Location / Place' },
  T: { ar: 'ظرف زمان', en: 'Time Noun / Adverb' },
  PN: { ar: 'اسم علم', en: 'Proper Noun' },
  PRON: { ar: 'ضمير', en: 'Pronoun' },
  DEM: { ar: 'اسم إشارة', en: 'Demonstrative' },
  REL: { ar: 'اسم موصول', en: 'Relative Pronoun' },
  N: { ar: 'اسم عام', en: 'Common Noun' },
};

let cachedVocabularyCatalog: VocabularyCatalogPayload | null = null;

function classifyNounCategory(parsed: ReturnType<typeof parseMorphFeatures>): NounVocabCategory {
  if (parsed.derivation === 'ACT_PCPL') return 'ACT_PCPL';
  if (parsed.derivation === 'PASS_PCPL') return 'PASS_PCPL';
  if (parsed.derivation === 'VN') return 'VN';
  if (parsed.pos === 'ADJ') return 'ADJ';
  if (parsed.pos === 'LOC') return 'LOC';
  if (parsed.pos === 'T') return 'T';
  if (parsed.pos === 'PN') return 'PN';
  if (parsed.pos === 'PRON') return 'PRON';
  if (parsed.pos === 'DEM') return 'DEM';
  if (parsed.pos === 'REL') return 'REL';
  return 'N';
}

export async function getVocabularyCatalog(): Promise<VocabularyCatalogPayload> {
  await ensureQuranLinguisticsLoaded();
  if (cachedVocabularyCatalog) return cachedVocabularyCatalog;

  const particleMap = new Map<string, VocabParticleItem>();
  const verbMap = new Map<
    string,
    {
      lemma: string;
      rootArabic: string | null;
      verbForm: string;
      arabicSample: string;
      pastFormAr?: string;
      presentFormAr?: string;
      meaningSet: Set<string>;
      count: number;
      comboCounts: Record<string, number>;
      sampleLocation: string;
    }
  >();
  const verbFormTotals = new Map<string, { form: string; total: number; combos: Record<string, number> }>();

  const nounMap = new Map<
    string,
    VocabNounItem & { meaningSet: Set<string> }
  >();
  const rootMap = new Map<
    string,
    {
      rootArabic: string;
      totalCount: number;
      verbCount: number;
      nounCount: number;
      lemmaCounts: Map<string, number>;
      sampleLocation: string;
    }
  >();

  let particleOccurrences = 0;
  let verbOccurrences = 0;
  let nounOccurrences = 0;

  for (const lines of store.rawMorphByAyah.values()) {
    for (const line of lines) {
      const cols = line.split('\t');
      if (cols.length < 4) continue;
      const [loc, arabic, tag, featStr] = cols;
      const parsed = parseMorphFeatures(tag, featStr);
      const locParts = loc.split(':');
      const sNum = Number(locParts[0]);
      const aNum = Number(locParts[1]);
      const wNum = Number(locParts[2]);
      const wordLoc = `${sNum}:${aNum}:${wNum}`;
      const lem = (parsed.lemma || arabic).trim();

      const isParticle = tag === 'P' || (parsed.pos === 'INTG' && lem === 'أ');

      if (isParticle) {
        particleOccurrences++;
        const posMeta = POS_INFO[parsed.pos] || { en: parsed.pos, ar: parsed.pos, color: '#64748B' };
        const pKey = `${parsed.pos}::${lem}`;
        const existing = particleMap.get(pKey);
        if (existing) {
          existing.count++;
        } else {
          const lex = lookupParticleLexicon(parsed.pos, lem);
          particleMap.set(pKey, {
            key: pKey,
            pos: parsed.pos,
            posArabic: posMeta.ar,
            posLabel: posMeta.en,
            lemma: lem,
            arabicSample: arabic,
            count: 1,
            categoryKey: lex.categoryKey,
            categoryAr: lex.categoryAr,
            categoryEn: lex.categoryEn,
            meaningAr: lex.meaningAr,
            meaningEn: lex.meaningEn,
            sampleLocation: wordLoc,
          });
        }
        continue;
      }

      if (parsed.root) {
        let rEntry = rootMap.get(parsed.root);
        if (!rEntry) {
          rEntry = {
            rootArabic: parsed.root,
            totalCount: 0,
            verbCount: 0,
            nounCount: 0,
            lemmaCounts: new Map(),
            sampleLocation: wordLoc,
          };
          rootMap.set(parsed.root, rEntry);
        }
        rEntry.totalCount++;
        if (tag === 'V') rEntry.verbCount++;
        else rEntry.nounCount++;
        rEntry.lemmaCounts.set(lem, (rEntry.lemmaCounts.get(lem) || 0) + 1);
      }

      const wbwTrans = store.wbwGlossByWord.get(wordLoc)?.trans;

      if (tag === 'V') {
        verbOccurrences++;
        const form = parsed.verbForm || '1';
        const voice: 'ACT' | 'PASS' = parsed.voice === 'PASS' ? 'PASS' : 'ACT';
        const aspect: 'PERF' | 'IMPF' | 'IMPV' = parsed.aspect || 'PERF';
        const comboKey = `${voice}:${aspect}`;

        let vfStat = verbFormTotals.get(form);
        if (!vfStat) {
          vfStat = { form, total: 0, combos: {} };
          verbFormTotals.set(form, vfStat);
        }
        vfStat.total++;
        vfStat.combos[comboKey] = (vfStat.combos[comboKey] || 0) + 1;

        const vKey = `${form}::${lem}::${parsed.root || ''}`;
        let vItem = verbMap.get(vKey);
        if (!vItem) {
          vItem = {
            lemma: lem,
            rootArabic: parsed.root || null,
            verbForm: form,
            arabicSample: arabic,
            pastFormAr: normalizeVerbPastLemma(lem, form, parsed.root),
            meaningSet: new Set<string>(),
            count: 0,
            comboCounts: {},
            sampleLocation: wordLoc,
          };
          verbMap.set(vKey, vItem);
        }
        if (aspect === 'PERF' && parsed.person === '3' && parsed.gender === 'M' && parsed.number === 'S') {
          vItem.pastFormAr = arabic;
        } else if (aspect === 'IMPF') {
          if (parsed.person === '3' && parsed.gender === 'M' && parsed.number === 'S') {
            vItem.presentFormAr = arabic;
          } else if (!vItem.presentFormAr && (parsed.number === 'S' || (parsed.person === '1' && parsed.number === 'P'))) {
            vItem.presentFormAr = toThirdPersonImpf(arabic);
          }
        }
        if (wbwTrans && vItem.meaningSet.size < 3) {
          const cleanM = cleanGlossDisplay(wbwTrans);
          if (cleanM) vItem.meaningSet.add(cleanM);
        }
        vItem.count++;
        vItem.comboCounts[comboKey] = (vItem.comboCounts[comboKey] || 0) + 1;
      } else if (tag === 'N') {
        nounOccurrences++;
        const cat = classifyNounCategory(parsed);
        const catMeta = NOUN_CATEGORY_LABELS[cat];
        const nKey = `${cat}::${lem}::${parsed.root || ''}`;
        let existingN = nounMap.get(nKey);
        if (!existingN) {
          existingN = {
            key: nKey,
            category: cat,
            categoryAr: catMeta.ar,
            categoryEn: catMeta.en,
            lemma: lem,
            rootArabic: parsed.root || null,
            arabicSample: arabic,
            singularAr: parsed.number === 'S' ? arabic : lem,
            meaningSet: new Set<string>(),
            count: 0,
            sampleLocation: wordLoc,
          };
          nounMap.set(nKey, existingN);
        }
        if (parsed.number === 'S') {
          existingN.singularAr = existingN.singularAr || arabic;
        } else if (parsed.number === 'P' && !existingN.pluralAr) {
          existingN.pluralAr = arabic;
        }
        if (wbwTrans && existingN.meaningSet.size < 3) {
          const cleanM = cleanGlossDisplay(wbwTrans);
          if (cleanM) existingN.meaningSet.add(cleanM);
        }
        existingN.count++;
      }
    }
  }

  const particles = Array.from(particleMap.values()).sort((a, b) => b.count - a.count);

  const verbs: VocabVerbItem[] = Array.from(verbMap.entries())
    .map(([key, v]) => {
      const voicesSet = new Set<'ACT' | 'PASS'>();
      const aspectsSet = new Set<'PERF' | 'IMPF' | 'IMPV'>();
      for (const ck of Object.keys(v.comboCounts)) {
        const [vo, asp] = ck.split(':') as ['ACT' | 'PASS', 'PERF' | 'IMPF' | 'IMPV'];
        if (vo) voicesSet.add(vo);
        if (asp) aspectsSet.add(asp);
      }
      return {
        key,
        lemma: v.lemma,
        rootArabic: v.rootArabic,
        verbForm: v.verbForm,
        arabicSample: v.arabicSample,
        pastFormAr: v.pastFormAr,
        presentFormAr: v.presentFormAr,
        meaningSummary: Array.from(v.meaningSet).slice(0, 2).join(' · ') || undefined,
        count: v.count,
        voices: Array.from(voicesSet),
        aspects: Array.from(aspectsSet),
        comboCounts: v.comboCounts,
        sampleLocation: v.sampleLocation,
      };
    })
    .sort((a, b) => b.count - a.count);

  const verbFormStats = Array.from(verbFormTotals.values()).sort(
    (a, b) => Number(a.form) - Number(b.form)
  );

  const nouns: VocabNounItem[] = Array.from(nounMap.values())
    .map(({ meaningSet, ...n }) => ({
      ...n,
      pluralAr: n.pluralAr && n.pluralAr !== n.singularAr ? n.pluralAr : undefined,
      meaningSummary: Array.from(meaningSet).slice(0, 2).join(' · ') || undefined,
    }))
    .sort((a, b) => b.count - a.count);

  const nounCategoryCounts = {
    ADJ: { count: 0, uniqueLemmas: 0 },
    ACT_PCPL: { count: 0, uniqueLemmas: 0 },
    PASS_PCPL: { count: 0, uniqueLemmas: 0 },
    VN: { count: 0, uniqueLemmas: 0 },
    LOC: { count: 0, uniqueLemmas: 0 },
    T: { count: 0, uniqueLemmas: 0 },
    PN: { count: 0, uniqueLemmas: 0 },
    PRON: { count: 0, uniqueLemmas: 0 },
    DEM: { count: 0, uniqueLemmas: 0 },
    REL: { count: 0, uniqueLemmas: 0 },
    N: { count: 0, uniqueLemmas: 0 },
  } as Record<NounVocabCategory, { count: number; uniqueLemmas: number }>;

  for (const n of nouns) {
    nounCategoryCounts[n.category].count += n.count;
    nounCategoryCounts[n.category].uniqueLemmas += 1;
  }

  const roots: VocabRootItem[] = Array.from(rootMap.values())
    .map((r) => ({
      rootArabic: r.rootArabic,
      spacedRoot: r.rootArabic.split('').join(' '),
      totalCount: r.totalCount,
      verbCount: r.verbCount,
      nounCount: r.nounCount,
      topForms: Array.from(r.lemmaCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([lem]) => lem),
      sampleLocation: r.sampleLocation,
    }))
    .sort((a, b) => b.totalCount - a.totalCount);

  cachedVocabularyCatalog = {
    summary: {
      particleTypes: particles.length,
      particleOccurrences,
      verbLemmas: verbs.length,
      verbOccurrences,
      nounLemmas: nouns.length,
      nounOccurrences,
      rootCount: roots.length,
    },
    particles,
    verbFormStats,
    verbs,
    nounCategoryCounts,
    nouns,
    roots,
  };

  return cachedVocabularyCatalog;
}

export async function getVocabularyOccurrences(params: {
  kind: 'particle' | 'verb' | 'noun' | 'root';
  lemma?: string;
  pos?: string;
  verbForm?: string;
  voice?: 'ACT' | 'PASS';
  aspect?: 'PERF' | 'IMPF' | 'IMPV';
  nounCategory?: NounVocabCategory;
  root?: string;
  surah?: number;
  limit?: number;
}): Promise<{
  totalOccurrences: number;
  sections: WordRootSection[];
}> {
  await ensureQuranLinguisticsLoaded();
  const limit = Math.max(10, Math.min(300, params.limit || 120));
  const sectionMap = new Map<string, { label: string; meaning?: string; count: number; occurrences: WordRootOccurrence[] }>();
  let totalOccurrences = 0;

  for (const [ayahKey, lines] of store.rawMorphByAyah.entries()) {
    const surahNum = Number(ayahKey.split(':')[0]);
    if (params.surah && surahNum !== params.surah) continue;

    let quickMatch = false;
    for (const l of lines) {
      if ((params.kind === 'root' || params.kind === 'verb') && params.root) {
        if (l.includes(`ROOT:${params.root}`)) {
          quickMatch = true;
          break;
        }
      } else if (params.kind === 'verb' && !params.root) {
        if (l.includes('\tV\t')) {
          quickMatch = true;
          break;
        }
      } else if (params.lemma) {
        if (l.includes(`LEM:${params.lemma}`) || l.includes(`\t${params.lemma}\t`)) {
          quickMatch = true;
          break;
        }
      } else {
        quickMatch = true;
        break;
      }
    }
    if (!quickMatch) continue;

    const words = parseAyahMorphologyOnDemand(ayahKey);
    for (let idx = 0; idx < words.length; idx++) {
      const w = words[idx];
      let matchedSeg: MorphSegment | undefined;

      if (params.kind === 'root' && params.root) {
        matchedSeg = w.segments.find((s) => s.root === params.root);
      } else if (params.kind === 'particle') {
        matchedSeg = w.segments.find((s) => {
          if (s.pos === 'DET' || !isParticlePos(s.pos)) return false;
          if (params.pos && s.pos !== params.pos) return false;
          if (params.lemma && (s.lemma || s.arabic) !== params.lemma) return false;
          return true;
        });
      } else if (params.kind === 'verb') {
        matchedSeg = w.segments.find((s) => {
          if (s.pos !== 'V') return false;
          if (params.lemma && (s.lemma || s.arabic) !== params.lemma) return false;
          if (params.verbForm && (s.verbForm || '1') !== params.verbForm) return false;
          if (params.voice) {
            const vVoice = s.voice === 'PASS' ? 'PASS' : 'ACT';
            if (vVoice !== params.voice) return false;
          }
          if (params.aspect && s.aspect !== params.aspect) return false;
          return true;
        });
      } else if (params.kind === 'noun') {
        matchedSeg = w.segments.find((s) => {
          if (s.pos === 'V' || s.pos === 'DET') return false;
          const isP =
            !['N', 'PN', 'ADJ', 'LOC', 'T', 'PRON', 'DEM', 'REL'].includes(s.pos) &&
            !s.derivation;
          if (isP) return false;
          if (params.lemma && (s.lemma || s.arabic) !== params.lemma) return false;
          if (params.nounCategory) {
            const cat =
              s.derivation === 'ACT_PCPL'
                ? 'ACT_PCPL'
                : s.derivation === 'PASS_PCPL'
                ? 'PASS_PCPL'
                : s.derivation === 'VN'
                ? 'VN'
                : s.pos === 'ADJ'
                ? 'ADJ'
                : s.pos === 'LOC'
                ? 'LOC'
                : s.pos === 'T'
                ? 'T'
                : s.pos === 'PN'
                ? 'PN'
                : s.pos === 'PRON'
                ? 'PRON'
                : s.pos === 'DEM'
                ? 'DEM'
                : s.pos === 'REL'
                ? 'REL'
                : 'N';
            if (cat !== params.nounCategory) return false;
          }
          return true;
        });
      }

      if (!matchedSeg) continue;
      totalOccurrences++;

      const roman: Record<string, string> = {
        '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V',
        '6': 'VI', '7': 'VII', '8': 'VIII', '9': 'IX', '10': 'X',
      };
      let sectionLabel = `${matchedSeg.posLabel} (${matchedSeg.posArabic})`;
      let sectionMeaning = normalizeIrabTerms(matchedSeg.englishDescription || matchedSeg.posLabel);
      if (params.kind === 'verb') {
        const aspectLabel =
          matchedSeg.aspect === 'PERF'
            ? 'Past · ماضٍ'
            : matchedSeg.aspect === 'IMPF'
            ? 'Present · مضارع'
            : 'Imperative · أمر';
        const voiceLabel = matchedSeg.voice === 'PASS' ? 'Passive · مبني للمجهول' : 'Active · مبني للمعلوم';
        const vf = matchedSeg.verbForm || '1';
        sectionLabel = `Form ${roman[vf] || vf} · ${aspectLabel} · ${voiceLabel}`;
      } else if (params.kind === 'particle') {
        const lex = lookupParticleLexicon(matchedSeg.pos, matchedSeg.lemma || params.lemma);
        sectionLabel = `${lex.categoryEn} (${lex.categoryAr})`;
        sectionMeaning = lex.meaningEn;
      } else if (params.kind === 'root') {
        sectionLabel = matchedSeg.verbForm
          ? `Form ${roman[matchedSeg.verbForm] || matchedSeg.verbForm} · ${matchedSeg.posLabel} (${matchedSeg.posArabic})`
          : `${matchedSeg.posLabel} (${matchedSeg.posArabic})`;
      }

      let bucket = sectionMap.get(sectionLabel);
      if (!bucket) {
        bucket = { label: sectionLabel, meaning: sectionMeaning, count: 0, occurrences: [] };
        sectionMap.set(sectionLabel, bucket);
      }
      bucket.count++;

      const currentSaved = Array.from(sectionMap.values()).reduce(
        (sum, b) => sum + b.occurrences.length,
        0
      );
      if (currentSaved < limit) {
        const wbw = lookupWordWbwGloss(w.surah, w.ayah, w.wordIndex);
        const beforeWords = words.slice(Math.max(0, idx - 3), idx).map((x) => x.arabicFull).join(' ');
        const afterWords = words.slice(idx + 1, idx + 4).map((x) => x.arabicFull).join(' ');
        bucket.occurrences.push({
          location: w.location,
          surah: w.surah,
          ayah: w.ayah,
          wordIndex: w.wordIndex,
          transliteration: wbw?.phonetic,
          translation: wbw?.trans || sectionMeaning || matchedSeg.posLabel,
          morphLabel: normalizeIrabTerms(matchedSeg.englishDescription || matchedSeg.posLabel),
          beforeArabic: beforeWords,
          targetArabic: w.arabicFull,
          afterArabic: afterWords,
        });
      }
    }
  }

  const sections: WordRootSection[] = Array.from(sectionMap.values())
    .sort((a, b) => b.count - a.count)
    .map((b) => ({
      heading: `${b.label} (${b.count.toLocaleString()}×)`,
      formLabel: b.label,
      meaning: b.meaning,
      occurrences: b.occurrences,
    }));

  enrichVerbAndNounMetadataForSections(sections);

  return { totalOccurrences, sections };
}


