export interface ParticleLexiconEntry {
  categoryKey:
    | 'prep'
    | 'conj'
    | 'neg_pro'
    | 'emph_cert'
    | 'acc_inna'
    | 'cond_exp'
    | 'intg_voc'
    | 'fut_impv'
    | 'discourse';
  categoryAr: string;
  categoryEn: string;
  meaningAr: string;
  meaningEn: string;
}

const EXACT_PARTICLE_LEXICON: Record<string, ParticleLexiconEntry> = {
  // Determiner
  'DET::ال': {
    categoryKey: 'discourse',
    categoryAr: 'أداة تعريف',
    categoryEn: 'Definite Article',
    meaningAr: '«أل» التعريف: تدخل على الأسماء فتُعرِّفها (للعهد أو الاستغراق أو الجنس).',
    meaningEn: 'The definite article ("the"), marking specificity, familiarity, or universality.',
  },

  // Prepositions (حروف الجر والقسم)
  'P::مِن': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'حرف جر يفيد ابتداء الغاية المكانية والزمانية، والتبعيض، والبيان، والسببية، والبدل، والتوكيد.',
    meaningEn: 'From, out of, of, some of, among, than, because of (origin, partitive, explanation, cause).',
  },
  'P::ب': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'الباء حرف جر يفيد الإلصاق، والاستعانة، والسببية، والمصاحبة، والظرفية، والقسم، والتعدية.',
    meaningEn: 'By, with, in, at, through, on account of, by means of (instrument, accompaniment, oath, cause).',
  },
  'P::ل': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'اللام الجارة تفيد الملك، والاختصاص، والاستحقاق، والتعليل، والعاقبة، والتقوية.',
    meaningEn: 'For, to, belonging to, because of, in order that (possession, dedication, purpose).',
  },
  'P::فِي': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'حرف جر يفيد الظرفية المكانية والزمانية، والمصاحبة، والسببية، والاستعلاء المجازي.',
    meaningEn: 'In, within, into, among, during, concerning, about (spatial/temporal containment).',
  },
  'P::عَلَى': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'حرف جر يفيد الاستعلاء الحسي أو المعنوي، والوجوب، والمصاحبة، والسببية، والمجاوزة.',
    meaningEn: 'On, upon, over, above, against, incumbent upon, in accordance with.',
  },
  'P::إِلَى': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'حرف جر يفيد انتهاء الغاية الزمانية أو المكانية، وقد يأتي بمعنى المصاحبة أو التبيين.',
    meaningEn: 'To, toward, until, up to (destination or endpoint in space or time).',
  },
  'P::عَن': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'حرف جر يفيد المجاوزة والبعد، أو التعليل، أو البدل، أو الاستعلاء.',
    meaningEn: 'From, away from, about, concerning, instead of, on behalf of.',
  },
  'P::ك': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر وتشبيه',
    categoryEn: 'Preposition of Comparison',
    meaningAr: 'الكاف حرف جر يفيد التشبيه والمماثلة أو التعليل.',
    meaningEn: 'Like, as, similar to, just as.',
  },
  'P::حَتَّى': {
    categoryKey: 'prep',
    categoryAr: 'حرف جر وغاية',
    categoryEn: 'Preposition (Until)',
    meaningAr: 'حرف جر يفيد انتهاء الغاية الزمانية أو المكانية.',
    meaningEn: 'Until, till, up to, even until.',
  },
  'P::و': {
    categoryKey: 'prep',
    categoryAr: 'واو القسم',
    categoryEn: 'Oath Preposition',
    meaningAr: 'واو القسم: حرف جر يجر المقسم به (مثل: وَالشَّمْسِ، وَالْعَصْرِ).',
    meaningEn: 'By (particle of solemn oath introducing what Allah swears by).',
  },
  'P::ت': {
    categoryKey: 'prep',
    categoryAr: 'تاء القسم',
    categoryEn: 'Oath Preposition',
    meaningAr: 'تاء القسم: حرف جر خاص بلفظ الجلالة «تَاللَّهِ» للتعجب أو التوكيد في القسم.',
    meaningEn: 'By Allah (solemn oath particle specifically preceding the Divine Name Allah).',
  },

  // Purpose / Imperative / Emphatic Lam
  'PRP::ل': {
    categoryKey: 'prep',
    categoryAr: 'لام التعليل',
    categoryEn: 'Particle of Purpose',
    meaningAr: 'لام التعليل (لام كي): تدل على أن ما بعدها علة وسبب وغاية لما قبلها.',
    meaningEn: 'So that, in order to, for the purpose of.',
  },
  'EMPH::ل': {
    categoryKey: 'emph_cert',
    categoryAr: 'لام التوكيد / القسم',
    categoryEn: 'Emphatic Prefix (Lam)',
    meaningAr: 'اللام المزحلقة أو لام الابتداء أو لام جواب القسم: لتأكيد الخبر وتحقيق المضمون.',
    meaningEn: 'Surely, certainly, indeed, verily (emphatic/oath-answer lam).',
  },
  'IMPV::ل': {
    categoryKey: 'fut_impv',
    categoryAr: 'لام الأمر',
    categoryEn: 'Imperative Lam',
    meaningAr: 'لام الأمر: حرف جزم يدخل على الفعل المضارع فيحوله إلى صيغة الطلب والأمر.',
    meaningEn: 'Let (him/them), should, must (مجزوم command prefix on imperfect verb).',
  },
  'DIST::ل': {
    categoryKey: 'discourse',
    categoryAr: 'لام البُعد',
    categoryEn: 'Particle of Distance',
    meaningAr: 'لام البعد: تتصل بأسماء الإشارة (مثل: ذَٰلِكَ، تِلْكَ) للدلالة على البُعد أو التعظيم.',
    meaningEn: 'Marker of distance/exaltation attached inside demonstratives like dhalika / tilka.',
  },

  // Conjunctions & Resumption & Discourse connectors
  'CONJ::و': {
    categoryKey: 'conj',
    categoryAr: 'واو العطف',
    categoryEn: 'Conjunction',
    meaningAr: 'الواو العاطفة: تفيد مطلق الجمع والاشتراك في الحكم دون اشتراط الترتيب.',
    meaningEn: 'And (coordinates words, phrases, or clauses together).',
  },
  'REM::و': {
    categoryKey: 'discourse',
    categoryAr: 'واو الاستئناف',
    categoryEn: 'Resumption Particle',
    meaningAr: 'الواو الاستئنافية: تبتدئ جملة جديدة مستقلة عما قبلها في الإعراب.',
    meaningEn: 'And / Now (introduces a new independent clause continuing the discourse).',
  },
  'CIRC::و': {
    categoryKey: 'discourse',
    categoryAr: 'واو الحال',
    categoryEn: 'Circumstantial Particle',
    meaningAr: 'واو الحال: تربط الجملة الحالية بما قبلها لبيان هيئة صاحب الحال وقت وقوع الفعل.',
    meaningEn: 'While, whereas, even as (introduces a circumstantial clause).',
  },
  'COM::و': {
    categoryKey: 'conj',
    categoryAr: 'واو المعية',
    categoryEn: 'Comitative Particle',
    meaningAr: 'واو المعية: تفيد المصاحبة بمعنى «مع» وتنصب الاسم أو الفعل بعدها.',
    meaningEn: 'Together with, along with (comitative waw).',
  },
  'SUP::و': {
    categoryKey: 'discourse',
    categoryAr: 'واو زائدة / صلة',
    categoryEn: 'Supplemental Particle',
    meaningAr: 'واو زائدة للتأكيد وتقوية الربط اللفظي في السياق.',
    meaningEn: 'Supplemental/rhetorical waw reinforcing continuity.',
  },
  'REM::ف': {
    categoryKey: 'discourse',
    categoryAr: 'فاء استئنافية / فصيحة',
    categoryEn: 'Resumption Particle',
    meaningAr: 'الفاء الاستئنافية: تبتدئ جملة جديدة مرتبطة في المعنى بما سبقها.',
    meaningEn: 'So, then, now (resumptive fa introducing a new sentence).',
  },
  'CONJ::ف': {
    categoryKey: 'conj',
    categoryAr: 'فاء العطف',
    categoryEn: 'Conjunction',
    meaningAr: 'الفاء العاطفة: تفيد الترتيب والتعقيب المباشر (وربما التسبب).',
    meaningEn: 'Then, and so, whereupon (immediate sequential conjunction).',
  },
  'RSLT::ف': {
    categoryKey: 'cond_exp',
    categoryAr: 'فاء جواب الشرط',
    categoryEn: 'Result Particle',
    meaningAr: 'الفاء الرابطة لجواب الشرط أو الأمر: تقرن الجزاء بالشرط.',
    meaningEn: 'Then (links conditional/imperative protasis to its result clause).',
  },
  'CAUS::ف': {
    categoryKey: 'conj',
    categoryAr: 'فاء السببية',
    categoryEn: 'Particle of Cause',
    meaningAr: 'فاء السببية: تجعل ما قبلها سبباً لما بعدها في سياق الطلب أو النفي.',
    meaningEn: 'So that, therefore, as a result (causal fa).',
  },
  'SUP::ف': {
    categoryKey: 'discourse',
    categoryAr: 'فاء زائدة للتزيين',
    categoryEn: 'Supplemental Particle',
    meaningAr: 'فاء زائدة في اللفظ لتحسين الكلام وتأكيده (كما في: فَإِنَّ، فَلَا).',
    meaningEn: 'Supplemental rhetorical fa.',
  },
  'CONJ::ثُمّ': {
    categoryKey: 'conj',
    categoryAr: 'حرف عطف (تراخٍ)',
    categoryEn: 'Conjunction',
    meaningAr: 'حرف عطف يفيد الترتيب مع التراخي والمهلة الزمنية أو المعنوية.',
    meaningEn: 'Then, thereafter, moreover (sequential conjunction with interval).',
  },
  'CONJ::أَو': {
    categoryKey: 'conj',
    categoryAr: 'حرف عطف (تخيير/شك)',
    categoryEn: 'Conjunction',
    meaningAr: 'حرف عطف يفيد التخيير، أو الإباحة، أو الشك، أو التقسيم، أو الإضراب.',
    meaningEn: 'Or, either ... or, or else.',
  },
  'CONJ::أَم': {
    categoryKey: 'conj',
    categoryAr: 'حرف عطف (معادلة)',
    categoryEn: 'Conjunction',
    meaningAr: '«أم» المتصلة (المعادلة للهمزة) أو المنقطعة (بمعنى بل للاستفهام الإضرابي).',
    meaningEn: 'Or (in questions / alternatives), or rather.',
  },
  'CONJ::بَل': {
    categoryKey: 'conj',
    categoryAr: 'حرف عطف وإضراب',
    categoryEn: 'Conjunction',
    meaningAr: 'حرف عطف يفيد الإضراب عن الحكم السابق وإثباته لما بعده.',
    meaningEn: 'Rather, nay, but.',
  },
  'RET::بَل': {
    categoryKey: 'discourse',
    categoryAr: 'حرف إضراب',
    categoryEn: 'Retraction Particle',
    meaningAr: '«بل» للإضراب الانتقالي أو الإبطالي للرد والانتقال إلى معنى أدق.',
    meaningEn: 'Nay rather, on the contrary, instead.',
  },
  'INC::بَل': {
    categoryKey: 'discourse',
    categoryAr: 'حرف إضراب وابتداء',
    categoryEn: 'Inceptive / Retraction Particle',
    meaningAr: '«بل» للانتقال والابتداء بجملة جديدة تبطل أو تستدرك ما قبلها.',
    meaningEn: 'Nay, in fact, rather.',
  },
  'AMD::لٰكِن': {
    categoryKey: 'discourse',
    categoryAr: 'حرف استدراك',
    categoryEn: 'Amendment Particle',
    meaningAr: '«لكن» المخففة: حرف استدراك يرفع توهماً يتولد من الكلام السابق.',
    meaningEn: 'But, however, yet.',
  },

  // Accusative / Sisters of Inna (الحروف الناسخة)
  'ACC::إِنّ': {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف توكيد ونصب',
    categoryEn: 'Accusative Particle (Inna)',
    meaningAr: '«إِنَّ»: حرف مشبه بالفعل ينصب المبتدأ ويرفع الخبر، يفيد التوكيد وتحقيق المعنى.',
    meaningEn: 'Indeed, verily, surely (emphatic particle governing its subject in منصوب).',
  },
  'ACC::أَنّ': {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف توكيد ومصدري',
    categoryEn: 'Inna Sister (Anna)',
    meaningAr: '«أَنَّ»: حرف توكيد ونصب يؤول مع اسمه وخبره بمصدر.',
    meaningEn: 'That, indeed that (subordinating emphatic particle).',
  },
  'ACC::لَعَلّ': {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف ترجٍّ ونصب',
    categoryEn: 'Particle of Hope / Purpose',
    meaningAr: '«لَعَلَّ»: من أخوات «إن» تفيد الترجي أو الإشفاق أو التعليل والغاية في القرآن.',
    meaningEn: 'Perhaps, so that, in order that, it may be that.',
  },
  'ACC::لٰكِنّ': {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف استدراك ونصب',
    categoryEn: 'Amendment Particle (Lakinna)',
    meaningAr: '«لَٰكِنَّ»: من أخوات «إن» تفيد الاستدراك (تقرير حكم يزيل توهم ضده).',
    meaningEn: 'But, however, yet (followed by noun/pronoun in منصوب).',
  },
  'ACC::كَأَنّ': {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف تشبيه ونصب',
    categoryEn: 'Particle of Resemblance',
    meaningAr: '«كَأَنَّ»: من أخوات «إن» تفيد التشبيه المؤكد أو الظن.',
    meaningEn: 'As though, as if, as it were.',
  },
  'ACC::كَأَنْ': {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف تشبيه مخفف',
    categoryEn: 'Lightened Resemblance Particle',
    meaningAr: '«كَأَنْ» المخففة من الثقيلة للتشبيه.',
    meaningEn: 'As though, as if.',
  },
  'ACC::لَيْت': {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف تمنٍّ ونصب',
    categoryEn: 'Particle of Wishing',
    meaningAr: '«لَيْتَ»: من أخوات «إن» تفيد التمني (طلب ما يتعذر أو يعسر وقوعه).',
    meaningEn: 'Would that, O that, I wish that.',
  },

  // Negation & Prohibition (حروف النفي والنهي)
  'NEG::لا': {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف نفي',
    categoryEn: 'Negative Particle',
    meaningAr: '«لا» النافية: تنفي الفعل المضارع أو الماضي أو الجنس (لا النافية للجنس).',
    meaningEn: 'Not, no, neither/nor (general negation or categorical negation).',
  },
  'PRO::لا': {
    categoryKey: 'neg_pro',
    categoryAr: 'لا الناهية الجازمة',
    categoryEn: 'Prohibition Particle',
    meaningAr: '«لا» الناهية: تجزم الفعل المضارع وتفيد طلب الكف والترك والنهي.',
    meaningEn: 'Do not! (مجزوم prohibitive particle).',
  },
  'NEG::ما': {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف نفي',
    categoryEn: 'Negative Particle',
    meaningAr: '«ما» النافية: تنفي الجملة الاسمية أو الفعل الماضي أو المضارع في الحال.',
    meaningEn: 'Not, never, did not (negates verbs and noun-headed sentences).',
  },
  'NEG::لَم': {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف نفي وجزم وقلب',
    categoryEn: 'Negative (مجزوم) Particle',
    meaningAr: '«لَمْ»: تنفي الفعل المضارع وتجزمه وتقلب زمانه إلى الماضي.',
    meaningEn: 'Did not, has not (negates imperfect verb into مجزوم and shifts meaning to past).',
  },
  'NEG::إِن': {
    categoryKey: 'neg_pro',
    categoryAr: 'إن النافية',
    categoryEn: 'Negative Particle',
    meaningAr: '«إِنْ» النافية: تأتي بمعنى «ما» النافية، وغالباً ما يقترن خبرها بـ«إلّا».',
    meaningEn: 'Not (literary negation, often paired with illa meaning "nothing but").',
  },
  'NEG::لَن': {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف نفي ونصب واستقبال',
    categoryEn: 'Emphatic Future Negation',
    meaningAr: '«لَنْ»: تنصب المضارع وتنفي وقوعه في المستقبل نفياً مؤكداً.',
    meaningEn: 'Will never, shall not (emphatic future negation governing منصوب).',
  },
  'NEG::لَمّا': {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف نفي وجزم (لمّا)',
    categoryEn: 'Negative ("Not Yet") Particle',
    meaningAr: '«لَمَّا»: تنفي المضارع وتجزمه وتفيد استمرار النفي إلى وقت التكلم (لم يقع بعد).',
    meaningEn: 'Not yet (مجزوم negation up to the present moment).',
  },
  'NEG::كَي': {
    categoryKey: 'neg_pro',
    categoryAr: 'كي (في سياق لكيلا)',
    categoryEn: 'Subordinating / Negative Context',
    meaningAr: 'ترد في تركيب «لِكَيْلَا» للنفي التعليلي.',
    meaningEn: 'So that not (in likay-la constructions).',
  },

  // Emphasis & Certainty
  'CERT::قَد': {
    categoryKey: 'emph_cert',
    categoryAr: 'حرف تحقيق / تقليل',
    categoryEn: 'Particle of Certainty',
    meaningAr: '«قَدْ»: تفيد التحقيق والتوكيد إذا دخلت على الماضي، والتقليل أو التكثير أو التوقع مع المضارع.',
    meaningEn: 'Certainly, indeed, already (with past); may/sometimes (with imperfect).',
  },
  'CERT::إِن': {
    categoryKey: 'emph_cert',
    categoryAr: 'إن المخففة من الثقيلة',
    categoryEn: 'Particle of Certainty',
    meaningAr: '«إِنْ» المخففة من «إِنَّ»: تفيد التوكيد وتلزمها اللام الفارقة في الخبر.',
    meaningEn: 'Indeed, truly (lightened from inna).',
  },
  'EMPH::ن': {
    categoryKey: 'emph_cert',
    categoryAr: 'نون التوكيد',
    categoryEn: 'Emphatic Nun',
    meaningAr: 'نون التوكيد الثقيلة أو الخفيفة: تتصل بآخر الفعل المضارع أو الأمر لتأكيد وقوعه.',
    meaningEn: 'Surely / definitely (emphatic suffix attached to verbs).',
  },

  // Conditional, Subordinating, Exception & Restriction
  'COND::إِن': {
    categoryKey: 'cond_exp',
    categoryAr: 'حرف شرط جازم',
    categoryEn: 'Conditional Particle',
    meaningAr: '«إِنْ» الشرطية: تجزم فعلين (فعل الشرط وجوابه) وتعلق حدوث الثاني على الأول.',
    meaningEn: 'If (conditional particle for possible conditions).',
  },
  'COND::لَو': {
    categoryKey: 'cond_exp',
    categoryAr: 'حرف شرط غير جازم',
    categoryEn: 'Conditional ("If / Had")',
    meaningAr: '«لَوْ»: حرف امتناع لامتناع (تدل على امتناع الجواب لامتناع الشرط) أو للتمني والعرض.',
    meaningEn: 'If, had it been, if only (counterfactual / hypothetical condition).',
  },
  'COND::لَوْلا': {
    categoryKey: 'cond_exp',
    categoryAr: 'حرف امتناع لوجود',
    categoryEn: 'Conditional ("Had it not been")',
    meaningAr: '«لَوْلَا» الشرطية: تفيد امتناع الجواب لوجود الاسم المرفوع بعدها (مبتدأ محذوف الخبر).',
    meaningEn: 'Had it not been for, were it not for.',
  },
  'COND::إِمّا': {
    categoryKey: 'cond_exp',
    categoryAr: 'أداة شرط مركبة (إن + ما)',
    categoryEn: 'Conditional ("If indeed")',
    meaningAr: '«إِمَّا»: مركبة من «إِنْ» الشرطية و«ما» الزائدة للتوكيد في الشرط.',
    meaningEn: 'If, whenever, should (emphatic conditional from in + ma).',
  },
  'RES::إِلّا': {
    categoryKey: 'cond_exp',
    categoryAr: 'أداة حصر',
    categoryEn: 'Restriction Particle',
    meaningAr: '«إِلَّا» للحصر والقصر في الكلام المنفي أو الاستفهام الإنكاري.',
    meaningEn: 'Except, only, nothing but (restriction in negative/interrogative context).',
  },
  'EXP::إِلّا': {
    categoryKey: 'cond_exp',
    categoryAr: 'أداة استثناء',
    categoryEn: 'Exceptive Particle',
    meaningAr: '«إِلَّا» للاستثناء التام: تخرج ما بعدها من حكم ما قبلها.',
    meaningEn: 'Except, save, unless (exception).',
  },
  'EXP::لَمّا': {
    categoryKey: 'cond_exp',
    categoryAr: 'أداة حصر (بمعنى إلّا)',
    categoryEn: 'Exceptive Particle',
    meaningAr: '«لَمَّا» بمعنى «إلّا» في نحو: إِن كُلُّ نَفْسٍ لَّمَّا عَلَيْهَا حَافِظٌ.',
    meaningEn: 'Except, but that (rare classical usage synonymous with illa).',
  },
  'SUB::أَن': {
    categoryKey: 'cond_exp',
    categoryAr: 'حرف مصدري ونصب',
    categoryEn: 'Subordinating Particle',
    meaningAr: '«أَنْ» المصدرية: تنصب الفعل المضارع وتُسبك مع الفعل بمصدر مؤول.',
    meaningEn: 'To, that (subordinating infinitival particle before imperfect/perfect verb).',
  },
  'SUB::ما': {
    categoryKey: 'cond_exp',
    categoryAr: 'ما المصدرية (والظرفية)',
    categoryEn: 'Subordinating Ma',
    meaningAr: '«ما» المصدرية تؤول مع الفعل بمصدر، والمصدرية الظرفية بمعنى «مدة دوام».',
    meaningEn: 'That which, as long as (verbal-noun forming or temporal-duration ma).',
  },
  'SUB::لَو': {
    categoryKey: 'cond_exp',
    categoryAr: 'لو المصدرية',
    categoryEn: 'Subordinating ("That")',
    meaningAr: '«لَوْ» المصدرية: تقع بعد فعل الودادة (يود أحدهم لو يُعمَّر) وتؤول بمصدر بمعنى «أنْ».',
    meaningEn: 'That / if (following verbs of wishing/loving like wadda).',
  },
  'SUB::كَي': {
    categoryKey: 'cond_exp',
    categoryAr: 'حرف تعليل ونصب',
    categoryEn: 'Particle of Purpose (Kay)',
    meaningAr: '«كَيْ»: حرف مصدري ونصب يفيد التعليل والغاية.',
    meaningEn: 'So that, in order that.',
  },
  'INT::أَن': {
    categoryKey: 'discourse',
    categoryAr: 'أن التفسيرية',
    categoryEn: 'Interpretation Particle',
    meaningAr: '«أَنْ» التفسيرية: تقع بعد جملة فيها معنى القول دون حروفه (بمعنى أيْ).',
    meaningEn: 'That (namely / saying — explanatory particle after verbs of calling/inspiration).',
  },
  'PREV::ما': {
    categoryKey: 'discourse',
    categoryAr: 'ما الكافة',
    categoryEn: 'Preventive Particle',
    meaningAr: '«ما» الكافة: تتصل بـ«إنّ» وأخواتها أو «رُبَّ» أو بعض الأفعال فتكفها عن العمل.',
    meaningEn: 'Preventive ma attached to inna/rabbama/etc., suspending grammatical government.',
  },
  'SUP::ما': {
    categoryKey: 'discourse',
    categoryAr: 'ما الزائدة للتوكيد',
    categoryEn: 'Supplemental Ma',
    meaningAr: '«ما» الزائدة للتوكيد والاتساع (بعد الشرط أو حروف الجر مثل: عَمَّا قَلِيل، فَبِمَا رَحْمَة).',
    meaningEn: 'Supplemental/emphatic ma reinforcing prepositions or conditionals.',
  },

  // Interrogative, Vocative, Exhortation, Answers, Future
  'INTG::أ': {
    categoryKey: 'intg_voc',
    categoryAr: 'همزة الاستفهام',
    categoryEn: 'Interrogative Prefix (Hamza)',
    meaningAr: 'همزة الاستفهام: حرف يُطلب به التصديق أو التصور أو التقرير أو الإنكار أو التعجب.',
    meaningEn: 'Is / Do / Have / Will...? (interrogative prefix for questions, rhetorical confirmation, or rebuke).',
  },
  'EQ::أ': {
    categoryKey: 'intg_voc',
    categoryAr: 'همزة التسوية',
    categoryEn: 'Equalization Particle',
    meaningAr: 'همزة التسوية: تدخل بعد لفظ «سواء» ونحوه وتفيد استواء الأمرين.',
    meaningEn: 'Whether (... or not — equalization prefix after sawa\'un).',
  },
  'INTG::هَل': {
    categoryKey: 'intg_voc',
    categoryAr: 'حرف استفهام',
    categoryEn: 'Interrogative Particle',
    meaningAr: '«هَلْ»: حرف استفهام يُطلب به التصديق، وقد يرد للنفي أو التقرير أو التوبيخ.',
    meaningEn: 'Is there / Have / Will / Are...? (yes/no or rhetorical interrogative).',
  },
  'VOC::ي': {
    categoryKey: 'intg_voc',
    categoryAr: 'ياء النداء',
    categoryEn: 'Vocative Particle',
    meaningAr: '«يَا» للنداء: حرف لنداء القريب والبعيد والتنبيه والتعظيم.',
    meaningEn: 'O! (vocative particle addressing someone or calling attention).',
  },
  'VOC::م': {
    categoryKey: 'intg_voc',
    categoryAr: 'ميم العوض (اللهمّ)',
    categoryEn: 'Vocative Suffix (Allahumma)',
    meaningAr: 'الميم المشددة في «اللَّهُمَّ» عوضاً عن «يَا» النداء المحذوفة.',
    meaningEn: 'O Allah! (vocative suffix -umma replacing ya in Allahumma).',
  },
  'FUT::س': {
    categoryKey: 'fut_impv',
    categoryAr: 'سين التنفيس (الاستقبال القريب)',
    categoryEn: 'Near-Future Prefix',
    meaningAr: 'السين: حرف استقبال يدخل على المضارع فيخلصه للمستقبل القريب.',
    meaningEn: 'Will, shall soon (near-future prefix attached to imperfect verbs).',
  },
  'FUT::سَوْف': {
    categoryKey: 'fut_impv',
    categoryAr: 'حرف تسويف واستقبال',
    categoryEn: 'Future Particle (Sawfa)',
    meaningAr: '«سَوْفَ»: حرف استقبال يخلص المضارع للمستقبل البعيد أو الوعيد المؤكد.',
    meaningEn: 'Will surely, soon / eventually (future particle).',
  },
  'ATT::أَلا': {
    categoryKey: 'intg_voc',
    categoryAr: 'ألا الاستفتاحية للتنبيه',
    categoryEn: 'Attention / Opening Particle',
    meaningAr: '«أَلَا»: حرف تنبيه واستفتاح يؤتى به لتأكيد ما بعده وتنبيه السامع إليه.',
    meaningEn: 'Unquestionably! Verily! Pay heed! (attention-calling opening particle).',
  },
  'ATT::ه': {
    categoryKey: 'intg_voc',
    categoryAr: 'هاء التنبيه',
    categoryEn: 'Attention Prefix (Ha)',
    meaningAr: 'هاء التنبيه: تتصل بأسماء الإشارة (هذا، هذه، هؤلاء) أو الضمائر (ها أنتم).',
    meaningEn: 'Lo / Behold / This (attention prefix attached to demonstratives and pronouns).',
  },
  'ADDR::كَ': {
    categoryKey: 'discourse',
    categoryAr: 'كاف الخطاب',
    categoryEn: 'Address Suffix',
    meaningAr: 'كاف الخطاب: حرف يتصل بأسماء الإشارة (ذَٰلِكَ، أُولَٰئِكَ) لبيان المخاطَب.',
    meaningEn: 'Particle of address attached to demonstratives (e.g. dhalika).',
  },
  'ADDR::كُمْ': {
    categoryKey: 'discourse',
    categoryAr: 'كاف الخطاب للجمع',
    categoryEn: 'Plural Address Suffix',
    meaningAr: 'حرف خطاب لجمع المذكر متصل باسم الإشارة (ذَٰلِكُمْ، أُولَٰئِكُمْ).',
    meaningEn: 'Plural address suffix attached to demonstratives (you all).',
  },
  'ADDR::كُمُ': {
    categoryKey: 'discourse',
    categoryAr: 'كاف الخطاب للجمع',
    categoryEn: 'Plural Address Suffix',
    meaningAr: 'حرف خطاب لجمع المذكر مضموم الميم لوصل الساكنين (ذَٰلِكُمُ).',
    meaningEn: 'Plural address suffix attached to demonstratives.',
  },
  'ADDR::كُم': {
    categoryKey: 'discourse',
    categoryAr: 'كاف الخطاب للجمع',
    categoryEn: 'Plural Address Suffix',
    meaningAr: 'حرف خطاب لجمع المذكر متصل باسم الإشارة.',
    meaningEn: 'Plural address suffix attached to demonstratives.',
  },
  'ADDR::كِ': {
    categoryKey: 'discourse',
    categoryAr: 'كاف الخطاب للمفردة',
    categoryEn: 'Feminine Address Suffix',
    meaningAr: 'حرف خطاب للمفردة المؤنثة (ذَٰلِكِ).',
    meaningEn: 'Feminine singular address suffix attached to demonstratives.',
  },
  'ADDR::كُمَا': {
    categoryKey: 'discourse',
    categoryAr: 'كاف الخطاب للمثنى',
    categoryEn: 'Dual Address Suffix',
    meaningAr: 'حرف خطاب للمثنى (ذَٰلِكُمَا، تِلْكُمَا).',
    meaningEn: 'Dual address suffix attached to demonstratives.',
  },
  'ADDR::كُنَّ': {
    categoryKey: 'discourse',
    categoryAr: 'كاف الخطاب لجمع المؤنث',
    categoryEn: 'Feminine Plural Address Suffix',
    meaningAr: 'حرف خطاب لجمع المؤنث (ذَٰلِكُنَّ).',
    meaningEn: 'Feminine plural address suffix attached to demonstratives.',
  },
  'EXH::لَوْلا': {
    categoryKey: 'intg_voc',
    categoryAr: 'حرف تحضيض وعرض',
    categoryEn: 'Exhortation Particle',
    meaningAr: '«لَوْلَا» للتحضيض والعرض: تأتي مع المضارع للحث أو التوبيخ بمعنى «هلّا».',
    meaningEn: 'Why not?! Why do you not... (urging / exhortation / mild rebuke).',
  },
  'EXL::أَمّا': {
    categoryKey: 'discourse',
    categoryAr: 'حرف شرط وتفصيل',
    categoryEn: 'Explanation Particle (Amma)',
    meaningAr: '«أَمَّا»: حرف شرط وتفصيل وتوكيد بمعنى «مهما يكن من شيء» وتقترن بجوابه الفاء.',
    meaningEn: 'As for, regarding (introduces detailed topic followed by fa-).',
  },
  'EXL::إِمّا': {
    categoryKey: 'discourse',
    categoryAr: 'حرف تفصيل وتخيير',
    categoryEn: 'Explanation Particle (Imma)',
    meaningAr: '«إِمَّا»: حرف تفصيل أو تخيير أو إباحة (مثل: إِمَّا شَاكِرًا وَإِمَّا كَفُورًا).',
    meaningEn: 'Either ... or (distributive/alternative particle).',
  },
  'SUR::إِذا': {
    categoryKey: 'discourse',
    categoryAr: 'إذا الفجائية',
    categoryEn: 'Surprise Particle',
    meaningAr: '«إِذَا» الفجائية: تدل على المفاجأة والوقوع غير المتوقع، وتختص بالجمل الاسمية.',
    meaningEn: 'Behold! Suddenly! All at once (particle of suddenness).',
  },
  'INC::حَتَّى': {
    categoryKey: 'discourse',
    categoryAr: 'حتى الابتدائية',
    categoryEn: 'Inceptive Particle (Hatta)',
    meaningAr: '«حَتَّى» الابتدائية: حرف لابتداء جملة جديدة مستقلة عما قبلها في المعنى والإعراب.',
    meaningEn: 'Until / Even so (introduces an independent clause).',
  },
  'AVR::كَلّا': {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف ردع وزجر',
    categoryEn: 'Aversion / Rebuke Particle',
    meaningAr: '«كَلَّا»: حرف ردع وزجر عمّا سبق، وقد يأتي بمعنى «حقّاً» للتنبيه والتوكيد.',
    meaningEn: 'No indeed! Never! By no means! (emphatic rejection/rebuke, or "verily").',
  },
  'ANS::إِذًا': {
    categoryKey: 'discourse',
    categoryAr: 'حرف جواب وجزاء',
    categoryEn: 'Answer Particle',
    meaningAr: '«إِذًا»: حرف جواب وجزاء يدل على نتيجة تترتب على كلام سابق.',
    meaningEn: 'Then, in that case, therefore.',
  },
  'ANS::بَلَى': {
    categoryKey: 'discourse',
    categoryAr: 'حرف جواب للإثبات بعد النفي',
    categoryEn: 'Affirmative Answer ("Yes indeed")',
    meaningAr: '«بَلَى»: حرف جواب يُبطل النفي السابق ويثبت المضمون (مثل: بَلَىٰ قَدْ جَاءَتْكَ آيَاتِي).',
    meaningEn: 'Yes indeed! On the contrary! (affirming a previously negated question).',
  },
  'ANS::نَعَم': {
    categoryKey: 'discourse',
    categoryAr: 'حرف جواب',
    categoryEn: 'Answer Particle ("Yes")',
    meaningAr: '«نَعَمْ»: حرف جواب لتصديق الكلام السابق نفياً أو إثباتاً.',
    meaningEn: 'Yes.',
  },
  'ANS::إِي': {
    categoryKey: 'discourse',
    categoryAr: 'حرف جواب قبل القسم',
    categoryEn: 'Answer Particle ("Yes, by...")',
    meaningAr: '«إِي»: حرف جواب بمعنى «نعم» ولا يُستعمل إلا قبل القسم (إِي وَرَبِّي).',
    meaningEn: 'Yes indeed! (affirmative answer specifically preceding an oath).',
  },
};

const POS_FALLBACK_ENTRY: Record<string, ParticleLexiconEntry> = {
  INL: {
    categoryKey: 'discourse',
    categoryAr: 'حروف مقطعة',
    categoryEn: 'Quranic Initials',
    meaningAr: 'فواتح السور (الحروف المقطعة): من أسرار القرآن الدالة على إعجازه وتحدّي الفصحاء بمثل هذه الحروف.',
    meaningEn: 'Disjoined Quranic opening letters (Al-Huruf al-Muqattaʿat) at the start of Surahs.',
  },
  P: {
    categoryKey: 'prep',
    categoryAr: 'حرف جر',
    categoryEn: 'Preposition',
    meaningAr: 'حرف جر يربط الاسم الذي بعده بالفعل أو معناه.',
    meaningEn: 'Arabic preposition governing the following noun in مجرور.',
  },
  CONJ: {
    categoryKey: 'conj',
    categoryAr: 'حرف عطف',
    categoryEn: 'Conjunction',
    meaningAr: 'حرف عطف يربط بين الكلمات أو الجمل.',
    meaningEn: 'Coordinating conjunction linking words or clauses.',
  },
  NEG: {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف نفي',
    categoryEn: 'Negative Particle',
    meaningAr: 'حرف نفي ينفي وقوع الفعل أو اتصاف الاسم.',
    meaningEn: 'Negation particle.',
  },
  PRO: {
    categoryKey: 'neg_pro',
    categoryAr: 'حرف نهي',
    categoryEn: 'Prohibition Particle',
    meaningAr: 'حرف نهي يفيد طلب الكف والترك.',
    meaningEn: 'Prohibitive particle.',
  },
  EMPH: {
    categoryKey: 'emph_cert',
    categoryAr: 'حرف توكيد',
    categoryEn: 'Emphatic Particle',
    meaningAr: 'حرف يفيد تقوية الكلام وتوكيده.',
    meaningEn: 'Emphatic particle reinforcing certainty.',
  },
  CERT: {
    categoryKey: 'emph_cert',
    categoryAr: 'حرف تحقيق',
    categoryEn: 'Particle of Certainty',
    meaningAr: 'حرف تحقيق وتأكيد.',
    meaningEn: 'Particle of certainty.',
  },
  ACC: {
    categoryKey: 'acc_inna',
    categoryAr: 'حرف ناسخ',
    categoryEn: 'Inna & Sisters (حرف نصب)',
    meaningAr: 'من «إنّ» وأخواتها: يدخل على الجملة الاسمية فينصب المبتدأ ويرفع الخبر.',
    meaningEn: 'Sister of inna governing its subject in منصوب and predicate in مرفوع.',
  },
  COND: {
    categoryKey: 'cond_exp',
    categoryAr: 'أداة شرط',
    categoryEn: 'Conditional Particle',
    meaningAr: 'أداة شرط تربط بين فعل الشرط وجوابه.',
    meaningEn: 'Conditional particle.',
  },
  INTG: {
    categoryKey: 'intg_voc',
    categoryAr: 'حرف استفهام',
    categoryEn: 'Interrogative Particle',
    meaningAr: 'حرف استفهام للسؤال أو التقرير.',
    meaningEn: 'Interrogative particle.',
  },
  VOC: {
    categoryKey: 'intg_voc',
    categoryAr: 'حرف نداء',
    categoryEn: 'Vocative Particle',
    meaningAr: 'حرف نداء وتنبيه.',
    meaningEn: 'Vocative particle.',
  },
  FUT: {
    categoryKey: 'fut_impv',
    categoryAr: 'حرف استقبال',
    categoryEn: 'Future Particle',
    meaningAr: 'حرف استقبال يخلص المضارع للمستقبل.',
    meaningEn: 'Future tense marker.',
  },
};

const NON_PARTICLE_POS = new Set(['N', 'PN', 'ADJ', 'LOC', 'T', 'PRON', 'DEM', 'REL', 'V']);

export function isParticlePos(pos: string): boolean {
  return !NON_PARTICLE_POS.has(pos);
}

const ROOTLESS_NOUN_LEXICON: Record<string, { ar: string; en: string }> = {
  'ذُو': {
    ar: 'ذُو / ذَاتُ / أُولُو: اسم بمعنى صاحب أو صاحبة (أو جهة وناحية في مثل «ذات اليمين»).',
    en: 'Possessor of, owner of, endowed with (or "side/direction" in spatial phrases like dhat al-yamin).',
  },
  'ذَات': {
    ar: 'ذَات: مؤنث «ذو» بمعنى صاحبة أو ذات (أو جهة وناحية).',
    en: 'Possessor of, full of (feminine of dhu), or direction/side.',
  },
  'أُولُو': {
    ar: 'أُولُو / أُولَات: أصحاب (ذوو العقول أو الصفات).',
    en: 'Possessors of, people endowed with.',
  },
  'كُلّ': {
    ar: 'كُلّ: اسم يفيد الإحاطة والشمول لجميع الأفراد أو الأجزاء.',
    en: 'Every, all, each, entirety.',
  },
  'بَعْض': {
    ar: 'بَعْض: اسم يدل على جزء أو طائفة من الكل.',
    en: 'Some, a part of, one another.',
  },
  'غَيْر': {
    ar: 'غَيْر: اسم يفيد المغايرة والنفي لما بعده (سوى / بخلاف).',
    en: 'Other than, besides, non-, without.',
  },
  'مِثْل': {
    ar: 'مِثْل: اسم بمعنى شبيه ونظير ومماثل.',
    en: 'Like, similar to, equivalent to, the likeness of.',
  },
  'أَيّ': {
    ar: 'أَيّ: اسم استفهام أو شرط أو موصول أو صفة للكمال بحسب السياق.',
    en: 'Which, whichever, any, what.',
  },
  'عِنْد': {
    ar: 'عِنْد: ظرف مكان أو زمان يدل على الحضور والقرب والملكية.',
    en: 'With, at, near, in the presence of, from.',
  },
  'بَيْن': {
    ar: 'بَيْن: ظرف مكان أو زمان يدل على الوسط والبينونة.',
    en: 'Between, among, in front of, in the midst of.',
  },
  'قَبْل': {
    ar: 'قَبْل: ظرف زمان يدل على التقدم الزمني.',
    en: 'Before, previously, earlier than.',
  },
  'بَعْد': {
    ar: 'بَعْد: ظرف زمان يدل على التأخر الزمني.',
    en: 'After, afterwards, beyond.',
  },
  'فَوْق': {
    ar: 'فَوْق: ظرف مكان يدل على العلو والارتفاع.',
    en: 'Above, over, upon, higher than.',
  },
  'تَحْت': {
    ar: 'تَحْت: ظرف مكان يدل على الانخفاض والسفلية.',
    en: 'Under, beneath, below.',
  },
  'دُون': {
    ar: 'دُون: ظرف بمعنى غير أو سوى أو دون منزلة.',
    en: 'Besides, instead of, other than, short of, beneath.',
  },
  'مَع': {
    ar: 'مَع: ظرف أو اسم يدل على المصاحبة والاقتران.',
    en: 'With, together with, along with.',
  },
  'لَدَى': {
    ar: 'لَدَى / لَدُن: ظرف بمعنى عند (حضور أو قرب خاص).',
    en: 'With, from, in the presence of.',
  },
  'لَدُن': {
    ar: 'لَدُن: ظرف بمعنى عند يدل على القرب الشديد والاختصاص.',
    en: 'From (the presence of), directly from.',
  },
  'حَيْث': {
    ar: 'حَيْثُ: ظرف مكان مبني على الضم يدل على المكان أو الموضع.',
    en: 'Where, wherever, from where.',
  },
  'إِذ': {
    ar: 'إِذْ: ظرف زمان للماضي (تذكر حين كان كذا) وقد يأتي للتعليل.',
    en: 'When (referring to past time), since, because.',
  },
  'إِذَا': {
    ar: 'إِذَا: ظرف لما يستقبل من الزمان متضمن معنى الشرط غالباً.',
    en: 'When, whenever (usually conditional for future/general occurrence).',
  },
  'آل': {
    ar: 'آل: أهل الرجل وأتباعه وخاصته.',
    en: 'Family, household, people, or followers of.',
  },
  'أَب': {
    ar: 'أَب: الوالد أو الجد أو العم في الاستعمال القرآني.',
    en: 'Father, forefather, ancestor.',
  },
  'أَخ': {
    ar: 'أَخ: الشقيق في النسب أو الأخ في الدين والصحبة.',
    en: 'Brother (by blood, faith, or kinship).',
  },
  'ابْن': {
    ar: 'ابْن: الولد أو المنسوب إلى شيء (كابن السبيل).',
    en: 'Son, child, descendant, or one associated with (e.g., wayfarer).',
  },
  'يَد': {
    ar: 'يَد: العضو المعروف أو النعمة والقدرة والملك.',
    en: 'Hand, power, authority, or favor.',
  },
  'دَم': {
    ar: 'دَم: السائل الحيوي في العروق (دم القتيل أو الذبيحة).',
    en: 'Blood, bloodshed.',
  },
  'شَفَة': {
    ar: 'شَفَة: شفة الإنسان.',
    en: 'Lip.',
  },
  'سَنَة': {
    ar: 'سَنَة: العام الواحد (اثنا عشر شهراً) أو الجدب والقحط.',
    en: 'Year (or year of hardship/drought).',
  },
  'الَّذِي': {
    ar: 'الَّذِي / الَّذِينَ: اسم موصول يربط ما قبله بجملة الصلة.',
    en: 'Who, whom, which, the one who, those who.',
  },
  'الَّتِي': {
    ar: 'الَّتِي / اللَّاتِي / اللَّائِي: اسم موصول للمؤنث.',
    en: 'Who, which, the one (fem.) who, those (fem.) who.',
  },
  'ذَٰلِكَ': {
    ar: 'ذَٰلِكَ / ذَٰلِكُمْ: اسم إشارة للبعيد (مذكراً) للتعظيم أو الإشارة البعيدة.',
    en: 'That, such (far demonstrative).',
  },
  'تِلْكَ': {
    ar: 'تِلْكَ: اسم إشارة للمؤنث البعيد أو جمع غير العاقل.',
    en: 'That, those (feminine / non-human plural demonstrative).',
  },
  'هَٰذَا': {
    ar: 'هَٰذَا / هَٰذِهِ: اسم إشارة للقريب.',
    en: 'This (near demonstrative).',
  },
  'أُولَٰئِكَ': {
    ar: 'أُولَٰئِكَ: اسم إشارة لجمع العقلاء البعيد.',
    en: 'Those (plural demonstrative).',
  },
  'مَنْ': {
    ar: 'مَنْ: اسم موصول أو استفهامي أو شرطي للعاقل (بمعنى الذي أو أيّ شخص).',
    en: 'Who, whoever, the one who.',
  },
  'مَا': {
    ar: 'مَا: اسم موصول أو شرطي أو استفهامي لغير العاقل (بمعنى الذي).',
    en: 'What, whatever, that which.',
  },
};

export function lookupParticleLexicon(pos: string, lemma?: string): ParticleLexiconEntry {
  const cleanLem = (lemma || '').trim();
  const stripTashkeel = (s: string) => s.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '');
  const normLem = stripTashkeel(cleanLem);

  if (!isParticlePos(pos)) {
    const exactNom = ROOTLESS_NOUN_LEXICON[cleanLem];
    if (exactNom) {
      return {
        categoryKey: 'discourse',
        categoryAr: pos === 'LOC' ? 'ظرف مكان' : pos === 'T' ? 'ظرف زمان' : pos === 'ADJ' ? 'صفة' : 'اسم قرآني',
        categoryEn: pos === 'LOC' ? 'Location Adverb' : pos === 'T' ? 'Time Adverb' : pos === 'ADJ' ? 'Adjective' : 'Quranic Noun',
        meaningAr: exactNom.ar,
        meaningEn: exactNom.en,
      };
    }
    for (const [k, v] of Object.entries(ROOTLESS_NOUN_LEXICON)) {
      if (stripTashkeel(k) === normLem) {
        return {
          categoryKey: 'discourse',
          categoryAr: pos === 'LOC' ? 'ظرف مكان' : pos === 'T' ? 'ظرف زمان' : pos === 'ADJ' ? 'صفة' : 'اسم قرآني',
          categoryEn: pos === 'LOC' ? 'Location Adverb' : pos === 'T' ? 'Time Adverb' : pos === 'ADJ' ? 'Adjective' : 'Quranic Noun',
          meaningAr: v.ar,
          meaningEn: v.en,
        };
      }
    }

    const posMetaMap: Record<string, { ar: string; en: string; descAr: string; descEn: string }> = {
      N: { ar: 'اسم', en: 'Noun', descAr: `اسم قرآني (${cleanLem || '—'}) يرد بصيغ إعرابية متعددة حسب موقعه.`, descEn: `Quranic noun ("${cleanLem || '—'}") occurring across different contextual usages.` },
      PN: { ar: 'اسم علم', en: 'Proper Noun', descAr: `اسم علم (${cleanLem || '—'}) يدل على مسمى معين في القرآن.`, descEn: `Proper noun ("${cleanLem || '—'}") referring to a specific name in the Quran.` },
      ADJ: { ar: 'صفة', en: 'Adjective', descAr: `صفة / نعت (${cleanLem || '—'}) تصف الاسم في السياق القرآني.`, descEn: `Adjective ("${cleanLem || '—'}") describing an attribute.` },
      LOC: { ar: 'ظرف مكان', en: 'Location Adverb', descAr: `ظرف أو اسم مكان (${cleanLem || '—'}) يدل على الجهة أو الموضع.`, descEn: `Noun/adverb of place ("${cleanLem || '—'}").` },
      T: { ar: 'ظرف زمان', en: 'Time Adverb', descAr: `ظرف أو اسم زمان (${cleanLem || '—'}) يدل على الوقت.`, descEn: `Noun/adverb of time ("${cleanLem || '—'}").` },
      PRON: { ar: 'ضمير', en: 'Pronoun', descAr: 'ضمير يدل على المتكلم أو المخاطب أو الغائب.', descEn: 'Arabic pronoun referring to 1st, 2nd, or 3rd person.' },
      DEM: { ar: 'اسم إشارة', en: 'Demonstrative', descAr: 'اسم إشارة للقريب أو البعيد.', descEn: 'Demonstrative noun ("this, that, these, those").' },
      REL: { ar: 'اسم موصول', en: 'Relative Pronoun', descAr: 'اسم موصول يربط جملة الصلة بما قبله.', descEn: 'Relative pronoun ("who, which, that which").' },
    };
    const meta = posMetaMap[pos] || posMetaMap.N;
    return {
      categoryKey: 'discourse',
      categoryAr: meta.ar,
      categoryEn: meta.en,
      meaningAr: meta.descAr,
      meaningEn: meta.descEn,
    };
  }

  const key = `${pos}::${cleanLem}`;
  if (EXACT_PARTICLE_LEXICON[key]) return EXACT_PARTICLE_LEXICON[key];

  // Try matching exact POS with stripped diacritics if needed
  const normTarget = `${pos}::${normLem}`;
  for (const [k, v] of Object.entries(EXACT_PARTICLE_LEXICON)) {
    const [kPos, kLem] = k.split('::');
    if (`${kPos}::${stripTashkeel(kLem)}` === normTarget) {
      return v;
    }
  }

  if (POS_FALLBACK_ENTRY[pos]) return POS_FALLBACK_ENTRY[pos];

  return {
    categoryKey: 'discourse',
    categoryAr: 'حرف معنى',
    categoryEn: 'Quranic Particle',
    meaningAr: 'أداة ربط أو معنى نحوي في النص القرآني.',
    meaningEn: 'Arabic functional particle in the Quran.',
  };
}
