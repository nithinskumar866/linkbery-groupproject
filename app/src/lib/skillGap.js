// Job skill-gap finder, browser side (CONTRACT.md section 14).
// analyzeJob() asks the server (/api/skill-gap, which calls the AI model) for the
// skills in a job description and falls back to local keyword matching when the
// AI service is unavailable. Every job skill is then mapped onto Linkbery's own
// skill names so it can be compared with what the user has and with courses.
import { getAllCourses, getAllSkills } from './courses.js'
import { warnUnknownKeys } from './userStore.js'

export const MIN_JOB_TEXT = 30
export const MAX_JOB_TEXT = 6000
export const FALLBACK_NOTICE = 'The AI service is unavailable right now, so this uses basic skill matching.'
const ANALYZE_KEYS = ['haveSkills', 'signal', 'timeoutMs']
const MAX_COURSES = 6

/** Lowercase, "&" -> "and", punctuation -> single spaces (keeps + and # for C++ / C#). */
export const normalizeSkill = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()

// --- Synonyms: job-ad wording -> Linkbery skill name ---------------------------------
// Only entries whose target exists in the course data are used (see SYNONYMS below).
const SYNONYM_SOURCE = {
  // Programming languages and web
  'JavaScript': ['js', 'javascript', 'java script', 'es6', 'es2015', 'ecmascript', 'vanilla js', 'vanilla javascript'],
  'Python Programming': ['python', 'python3', 'python 3', 'python programming', 'python language', 'pandas', 'numpy', 'scipy'],
  'R Programming': ['r', 'r language', 'r programming', 'rstudio', 'tidyverse', 'ggplot2'],
  'Java': ['java', 'core java', 'java se'],
  'C': ['c', 'c language', 'c programming', 'ansi c'],
  'HTML': ['html', 'html5', 'html 5'],
  'CSS': ['css', 'css3', 'css 3', 'sass', 'scss', 'tailwind', 'tailwind css', 'bootstrap'],
  'React': ['react', 'reactjs', 'react js', 'react native', 'react hooks'],
  'Redux': ['redux', 'redux toolkit'],
  'Next.js': ['next', 'nextjs', 'next js'],
  'Node.js': ['node', 'nodejs', 'node js', 'express', 'expressjs', 'express js'],
  'Django': ['django', 'django rest framework', 'drf'],
  'Back-End Web Development': ['backend', 'back end', 'back end development', 'backend development', 'server side development', 'flask', 'fastapi', 'rest api', 'rest apis', 'restful api', 'restful apis', 'restful services', 'apis', 'api development'],
  'Front-End Web Development': ['frontend', 'front end', 'front end development', 'frontend development', 'client side development'],
  'Full-Stack Web Development': ['full stack', 'fullstack', 'full stack development', 'mern', 'mern stack', 'mean stack'],
  'Web Development': ['web development', 'web dev', 'web applications', 'web apps'],
  'Web Design': ['web design', 'responsive design', 'responsive web design'],
  'Computer Programming': ['programming', 'coding', 'computer programming'],
  'Programming Principles': ['oop', 'object oriented programming', 'object oriented design', 'solid principles', 'clean code'],
  'Design Patterns': ['design patterns'],
  'Data Structures': ['data structures', 'dsa', 'data structures and algorithms'],
  'Algorithms': ['algorithms', 'algorithm design'],
  'Computer Science': ['computer science', 'cs fundamentals'],
  // Data
  'SQL': ['sql', 'mysql', 'postgres', 'postgresql', 'sql server', 'ms sql', 'mssql', 't sql', 'tsql', 'pl sql', 'plsql', 'sqlite', 'oracle sql', 'sql queries', 'bigquery', 'snowflake', 'redshift'],
  'NoSQL': ['nosql', 'mongo', 'mongodb', 'cassandra', 'dynamodb', 'redis', 'couchdb', 'firebase', 'firestore'],
  'Databases': ['databases', 'database', 'rdbms', 'relational databases', 'relational database', 'database design', 'dbms'],
  'Database Administration': ['database administration', 'dba'],
  'Data Analysis': ['data analysis', 'data analytics', 'analytics', 'data analyst', 'analyzing data', 'analysing data'],
  'Exploratory Data Analysis': ['eda', 'exploratory data analysis'],
  'Data Science': ['data science', 'data scientist'],
  'Data Visualization': ['data visualization', 'data visualisation', 'data viz', 'dataviz', 'visualization', 'visualisation', 'dashboards', 'dashboard', 'dashboarding', 'matplotlib', 'seaborn', 'plotly', 'd3', 'd3 js'],
  'Data Visualization Software': ['power bi', 'powerbi', 'microsoft power bi', 'looker', 'looker studio', 'qlik', 'qlikview', 'qlik sense', 'google data studio'],
  'Tableau Software': ['tableau', 'tableau desktop'],
  'Microsoft Excel': ['excel', 'ms excel', 'microsoft excel', 'advanced excel', 'excel vba', 'vba', 'vlookup', 'pivot tables', 'pivot table', 'xlookup'],
  'Spreadsheet Software': ['spreadsheets', 'spreadsheet', 'google sheets'],
  'Extract Transform Load (ETL)': ['etl', 'elt', 'extract transform load', 'data pipelines', 'data pipeline', 'airflow', 'apache airflow'],
  'Big Data': ['big data', 'hadoop', 'spark', 'apache spark', 'pyspark', 'databricks', 'kafka', 'apache kafka', 'hive'],
  'Data Mining': ['data mining', 'web scraping'],
  'Data Model': ['data modeling', 'data modelling', 'data models', 'dimensional modeling'],
  'Data Management': ['data management', 'data governance', 'data quality', 'master data management'],
  'General Statistics': ['statistics', 'stats', 'statistical analysis', 'statistical methods', 'hypothesis testing', 'a b testing', 'ab testing', 'descriptive statistics', 'inferential statistics', 'statistical modeling', 'statistical modelling'],
  'Probability & Statistics': ['probability', 'probability and statistics', 'probability theory'],
  'Regression': ['regression', 'regression analysis', 'linear regression', 'logistic regression'],
  'Statistical Programming': ['statistical programming', 'sas', 'spss', 'stata'],
  // AI / ML
  'Machine Learning': ['ml', 'machine learning', 'scikit learn', 'sklearn', 'xgboost', 'predictive modeling', 'predictive modelling', 'supervised learning', 'unsupervised learning'],
  'Deep Learning': ['dl', 'deep learning'],
  'Artificial Neural Networks': ['neural networks', 'neural network', 'ann', 'anns', 'cnn', 'cnns', 'rnn', 'rnns', 'lstm', 'transformers'],
  'Natural Language Processing': ['nlp', 'natural language processing', 'text mining', 'text analytics'],
  'Generative AI': ['genai', 'gen ai', 'generative ai', 'llm', 'llms', 'large language models', 'large language model', 'prompt engineering', 'rag', 'langchain', 'openai api', 'chatgpt'],
  'Artificial Intelligence': ['ai', 'artificial intelligence'],
  'Computer Vision': ['computer vision', 'opencv', 'image processing', 'image recognition'],
  'TensorFlow': ['tensorflow', 'tensor flow', 'keras'],
  'PyTorch': ['pytorch', 'torch'],
  'Reinforcement Learning': ['reinforcement learning'],
  'Machine Learning Software': ['mlops', 'ml ops', 'mlflow'],
  // Cloud / DevOps
  'Amazon Web Services': ['aws', 'amazon web services', 'ec2', 'aws lambda', 'amazon s3', 'aws s3', 'cloudformation'],
  'Cloud Platforms': ['gcp', 'google cloud', 'google cloud platform', 'azure', 'microsoft azure', 'ms azure', 'cloud platforms', 'oracle cloud'],
  'IBM Cloud': ['ibm cloud'],
  'Cloud Computing': ['cloud', 'cloud computing', 'cloud services', 'cloud technologies'],
  'Cloud Architecture': ['cloud architecture', 'solutions architecture'],
  'Cloud Infrastructure': ['cloud infrastructure', 'terraform', 'infrastructure as code', 'iac', 'pulumi'],
  'Software As A Service': ['saas', 'software as a service'],
  'Docker': ['docker', 'dockerfile', 'docker compose', 'containerization', 'containerisation'],
  'Containers': ['containers', 'container'],
  'Kubernetes': ['kubernetes', 'k8s', 'helm', 'openshift', 'eks', 'aks', 'gke'],
  'Continuous Integration': ['ci', 'ci cd', 'cicd', 'continuous integration', 'jenkins', 'github actions', 'gitlab ci', 'circleci', 'travis ci'],
  'Continuous Delivery': ['cd', 'continuous delivery', 'continuous deployment'],
  'DevOps': ['devops', 'dev ops', 'devsecops', 'site reliability engineering', 'sre', 'ansible'],
  'Git': ['git', 'github', 'gitlab', 'bitbucket'],
  'Version Control': ['version control', 'source control', 'svn'],
  'Linux': ['linux', 'unix', 'bash', 'shell scripting', 'shell', 'command line'],
  'Operating Systems': ['operating systems', 'windows server'],
  'Computer Networking': ['networking', 'computer networking', 'tcp ip', 'dns', 'network protocols', 'lan', 'wan'],
  'Network Architecture': ['network architecture', 'network design'],
  'Software Engineering': ['software engineering', 'software development', 'sdlc', 'software development life cycle'],
  'Software Architecture': ['software architecture', 'system design', 'systems design', 'microservices', 'distributed systems'],
  'Software Testing': ['software testing', 'testing', 'qa', 'quality assurance', 'test automation', 'automated testing', 'selenium', 'cypress', 'playwright'],
  'Unit Testing': ['unit testing', 'unit tests', 'tdd', 'test driven development', 'jest', 'pytest', 'junit', 'mocha'],
  'Automation': ['automation', 'scripting'],
  'Application Development': ['application development', 'app development'],
  // Security
  'Cybersecurity': ['cybersecurity', 'cyber security', 'information security', 'infosec', 'it security'],
  'Network Security': ['network security', 'firewalls', 'firewall', 'ids ips', 'vpn'],
  'Penetration Testing': ['penetration testing', 'pen testing', 'pentesting', 'pentest', 'vulnerability assessment', 'burp suite', 'metasploit'],
  'Ethical Hacking': ['ethical hacking'],
  'Cryptography': ['cryptography', 'encryption', 'pki'],
  'Computer Security Incident Management': ['incident response', 'incident management', 'siem', 'soc', 'splunk', 'threat detection'],
  'Software Security': ['application security', 'appsec', 'secure coding', 'owasp'],
  'Security Engineering': ['security engineering'],
  'Risk Management': ['risk management', 'risk assessment', 'risk analysis'],
  // Design / UX
  'Figma': ['figma'],
  'Wireframing': ['wireframing', 'wireframes', 'wireframe', 'prototyping', 'prototypes', 'mockups', 'balsamiq', 'adobe xd'],
  'User Experience Design': ['ux', 'ux design', 'user experience design', 'ui ux', 'ux ui', 'ui ux design', 'product design ux'],
  'User Experience': ['user experience'],
  'Visual Design': ['ui', 'ui design', 'user interface design', 'visual design', 'interface design'],
  'User Research': ['user research', 'ux research', 'user interviews'],
  'Usability Testing': ['usability testing', 'usability'],
  'Persona Research': ['personas', 'user personas', 'persona research'],
  'Design Thinking': ['design thinking'],
  'Interactive Design': ['interaction design', 'interactive design'],
  'Human Computer Interaction': ['hci', 'human computer interaction'],
  'Graphic Design': ['graphic design', 'graphics design', 'canva'],
  'Adobe Photoshop': ['photoshop', 'adobe photoshop'],
  'Adobe Illustrator': ['illustrator', 'adobe illustrator'],
  'Typography': ['typography'],
  'Branding': ['branding', 'brand design', 'brand identity'],
  'Product Design': ['product design'],
  // Marketing / business
  'Search Engine Optimization': ['seo', 'search engine optimization', 'search engine optimisation'],
  'Advertising': ['advertising', 'sem', 'ppc', 'google ads', 'paid ads', 'paid advertising', 'facebook ads', 'paid media'],
  'Social Media Marketing': ['social media marketing', 'smm', 'social media advertising'],
  'Social Media': ['social media', 'instagram', 'linkedin marketing'],
  'Email Marketing': ['email marketing', 'mailchimp', 'email campaigns'],
  'Digital Marketing': ['digital marketing', 'online marketing', 'content marketing', 'google analytics', 'growth marketing', 'performance marketing'],
  'Marketing': ['marketing'],
  'Marketing Management': ['marketing management', 'marketing strategy'],
  'Market Analysis': ['market research', 'market analysis', 'competitive analysis', 'competitor analysis'],
  'Customer Analysis': ['customer analysis', 'customer insights', 'customer segmentation'],
  'E-Commerce': ['ecommerce', 'e commerce', 'shopify'],
  'Sales': ['sales', 'b2b sales', 'business development'],
  'Business Analysis': ['business analysis', 'business analyst', 'requirements gathering', 'requirements analysis', 'business requirements'],
  'Business Strategy': ['business strategy', 'strategic planning', 'corporate strategy'],
  'Business Communication': ['business communication', 'business writing'],
  'Financial Analysis': ['financial analysis', 'financial modeling', 'financial modelling', 'fp and a', 'valuation', 'forecasting'],
  'Finance': ['finance'],
  'Accounting': ['accounting', 'bookkeeping', 'quickbooks', 'tally'],
  'Financial Accounting': ['financial accounting', 'financial reporting', 'gaap', 'ifrs'],
  'Corporate Finance': ['corporate finance'],
  'Economics': ['economics'],
  'Mergers & Acquisitions': ['m and a', 'mergers and acquisitions'],
  'Budget Management': ['budgeting', 'budget management', 'budget planning'],
  'Operations Management': ['operations management', 'operations'],
  'Supply Chain and Logistics': ['supply chain', 'supply chain management', 'logistics'],
  'Procurement': ['procurement', 'purchasing', 'sourcing'],
  'Entrepreneurship': ['entrepreneurship', 'startups'],
  'Customer Support': ['customer support', 'customer service', 'technical support', 'help desk', 'helpdesk'],
  // Project / product management and soft skills
  'Project Management': ['project management', 'project manager', 'project planning', 'jira', 'asana', 'ms project', 'microsoft project'],
  'PMP': ['pmp', 'pmp certification'],
  'Agile Software Development': ['agile', 'agile methodology', 'agile methodologies', 'agile development', 'kanban', 'safe'],
  'Scrum (Software Development)': ['scrum', 'scrum master', 'sprint planning'],
  'Product Management': ['product management', 'product manager', 'product roadmap', 'roadmapping'],
  'Technical Product Management': ['technical product management'],
  'Stakeholder Management': ['stakeholder management', 'stakeholder communication'],
  'Change Management': ['change management'],
  'People Management': ['people management', 'team management', 'managing teams'],
  'Leadership and Management': ['leadership', 'team leadership', 'leadership skills', 'management'],
  'Communication': ['communication', 'communication skills', 'verbal communication', 'written communication', 'presentation skills', 'presentations'],
  'Problem Solving': ['problem solving', 'problem solving skills', 'troubleshooting'],
  'Critical Thinking': ['critical thinking', 'analytical thinking', 'analytical skills'],
  'Collaboration': ['collaboration', 'teamwork', 'team player', 'cross functional collaboration'],
  'Decision Making': ['decision making'],
  'Emotional Intelligence': ['emotional intelligence'],
  'Writing': ['writing', 'technical writing', 'copywriting', 'content writing'],
  // Maths, science and creative fields
  'Mathematics': ['math', 'maths', 'mathematics'],
  'Linear Algebra': ['linear algebra', 'matrices'],
  'Calculus': ['calculus'],
  'Physics': ['physics'],
  'Biology': ['biology'],
  'Video Editing': ['video editing', 'premiere pro', 'adobe premiere', 'final cut', 'final cut pro', 'davinci resolve'],
  'Animation': ['animation', 'motion graphics', 'after effects'],
  'Photography': ['photography'],
  'Photo Editing': ['photo editing', 'lightroom', 'adobe lightroom'],
  'Cinematography': ['cinematography'],
  'Filmmaking': ['filmmaking', 'film making', 'video production'],
  'Storytelling': ['storytelling'],
  'Screenwriting': ['screenwriting', 'scriptwriting'],
  'Music Theory': ['music theory'],
  'Piano': ['piano'],
  'Physical Fitness': ['fitness', 'physical fitness'],
  'Yoga': ['yoga'],
}

// Linkbery skills that are too generic (or odd) to detect by keyword in a job ad.
// They can still be matched through the synonym table above or by exact name.
const BASIC_SKIP = new Set(
  ['planning', 'strategy', 'culture', 'composition', 'health', 'creativity', 'innovation', 'influencing', 'human learning',
    'small data', 'plot graphics', 'network model', 'data model', 'chords', 'design and product', 'research and design',
    'professional development', 'audit', 'flexibility', 'mindfulness', 'sales', 'operations', 'management', 'shell',
    'testing', 'container', 'ci', 'cd', 'ai', 'ui', 'ux', 'next', 'node', 'safe', 'soc', 'qa', 'lan', 'wan', 'torch',
    'express', 'cloud', 'programming', 'coding', 'scripting', 'analytics', 'visualization', 'visualisation',
    'dashboard', 'regression', 'valuation', 'forecasting', 'sourcing', 'purchasing', 'logistics', 'usability',
    'presentations', 'communication', 'collaboration', 'writing', 'leadership', 'security', 'rag', 'r', 'c', 'apis',
    'spreadsheet', 'matrices', 'ann', 'sem', 'tally', 'hive', 'helm', 'firebase', 'transformers'].map(normalizeSkill),
)
// Short or ambiguous words that need the original spelling to count as a skill in free text.
const CASE_SENSITIVE = {
  r: /(^|[\s,(/;:])R(?=$|[\s,)/;:.]|\s+(?:programming|language|studio))/,
  c: /(^|[\s,(/;:])C(?=$|[\s,)/;:]|\s+(?:programming|language))/,
  ai: /(^|[\s,(/;:])AI(?=$|[\s,)/;:.])/,
  ui: /(^|[\s,(/;:])UI(?=$|[\s,)/;:.])/,
  ux: /(^|[\s,(/;:])UX(?=$|[\s,)/;:.])/,
  ci: /(^|[\s,(/;:])CI(?=$|[\s,)/;:.])/,
  qa: /(^|[\s,(/;:])QA(?=$|[\s,)/;:.])/,
  rag: /(^|[\s,(/;:])RAG(?=$|[\s,)/;:.])/,
}

// --- Skill index ---------------------------------------------------------------------
let index = null // normalized name -> Linkbery skill name
let synonyms = null // normalized synonym -> Linkbery skill name

function buildIndex() {
  if (index) return
  index = new Map()
  const loose = new Map()
  for (const { name } of getAllSkills()) {
    const n = normalizeSkill(name)
    if (n && !index.has(n)) index.set(n, name) // sorted by count, so the common spelling wins
    const base = normalizeSkill(name.replace(/\([^)]*\)/g, ' '))
    if (base && base !== n && !loose.has(base)) loose.set(base, name)
  }
  for (const [k, v] of loose) if (!index.has(k)) index.set(k, v)
  // Synonym targets must exist (admin edits can remove skills).
  const canonical = new Map([...index.values()].map((v) => [v.toLowerCase(), v]))
  synonyms = new Map()
  for (const [target, words] of Object.entries(SYNONYM_SOURCE)) {
    const real = canonical.get(target.toLowerCase())
    if (!real) continue
    for (const w of words) {
      const n = normalizeSkill(w)
      if (n && !synonyms.has(n)) synonyms.set(n, real)
    }
  }
}

const lookup = (n) => index.get(n) ?? synonyms.get(n) ?? null

const LEAD_RE = /^(?:(?:hands on|working|solid|strong|good|deep|proven|basic|advanced|excellent|practical|professional|some|prior)\s+)*(?:(?:experience|knowledge|proficiency|expertise|familiarity|understanding|skills?|background|exposure)\s+(?:with|in|of|using)\s+)?(?:(?:hands on|working|solid|strong|good|deep|basic|advanced|excellent)\s+)*/
const TAIL_RE = /\s+(?:skills?|programming language|programming|language|languages|framework|frameworks|library|libraries|tools?|software|platform|basics|fundamentals|concepts|experience|knowledge|proficiency|expertise|development)$/

/** Map any skill name onto a Linkbery skill name, or null. */
export function matchSkill(name) {
  if (typeof name !== 'string') return null
  buildIndex()
  const raw = name.trim()
  if (!raw) return null
  const candidates = []
  const push = (s) => {
    const n = normalizeSkill(s)
    if (n && !candidates.includes(n)) candidates.push(n)
  }
  push(raw)
  const base = raw.replace(/\([^)]*\)/g, ' ').trim()
  push(base)
  for (const n of [...candidates]) {
    let stripped = n.replace(LEAD_RE, '')
    for (let i = 0; i < 2; i++) stripped = stripped.replace(TAIL_RE, '')
    push(stripped)
  }
  // "Python (pandas, NumPy)": try the words inside the brackets last.
  for (const m of raw.matchAll(/\(([^)]*)\)/g)) for (const part of m[1].split(/[,/;]| or | and /)) push(part)
  for (const n of candidates) {
    const hit = lookup(n)
    if (hit) return hit
  }
  return null
}

// --- Basic (local) extraction --------------------------------------------------------
const NICE_RE = /\b(nice to have|nice-to-have|good to have|preferred|preferably|a plus|is a plus|are a plus|bonus|desirable|desired|optional|advantageous|an advantage|ideally|familiarity)\b/i
const REQUIRED_HEADER_RE = /\b(requirements?|required|must have|must-have|qualifications|responsibilities|what you|you have|you will|skills|about you|key skills)\b/i

let phraseList = null
function buildPhrases() {
  if (phraseList) return
  buildIndex()
  const map = new Map()
  for (const [n, skill] of [...index, ...synonyms]) {
    if (BASIC_SKIP.has(n) || n.length < 2) continue
    if (!map.has(n)) map.set(n, skill)
  }
  phraseList = [...map].sort((a, b) => b[0].length - a[0].length)
}

function extractRole(text) {
  const label = text.match(/(?:^|\n)\s*(?:job title|position|role|title|job)\s*[:–—-]\s*([^\n.;|]{3,80})/i)
  if (label) return label[1].trim()
  const hiring = text.match(/\b(?:looking for|hiring|seeking|searching for|recruiting)\s+(?:(?:a talented|an experienced|a skilled|our next|an?|the)\s+)?([\w+#./-]+(?:[ \t]+[\w+#./-]+){0,5}?)(?=[ \t]+(?:to|who|with|that|for|in|at|on|join)\b|[ \t]*(?:[,;:!\n(]|\.(?:\s|$)|$))/i)
  if (hiring && hiring[1].trim().length >= 3) return hiring[1].trim()
  const first = text.split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  if (first.length >= 3 && first.length <= 60 && !/[.!?:]$/.test(first) && first.split(/\s+/).length <= 8) return first
  return null
}

export function extractSkillsBasic(text) {
  buildPhrases()
  const source = String(text ?? '')
  // Work line by line (bullets) and sentence by sentence; a short header line
  // such as "Nice to have:" changes the importance of the lines after it.
  const lines = source.split(/\r?\n/)
  let mode = 'required'
  const found = new Map() // skill -> importance
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const isHeader = trimmed.length <= 60 && (/:$/.test(trimmed) || /^#+\s/.test(trimmed) || trimmed.split(/\s+/).length <= 5 && !/[.,]/.test(trimmed))
    if (isHeader && NICE_RE.test(trimmed)) mode = 'nice'
    else if (isHeader && REQUIRED_HEADER_RE.test(trimmed)) mode = 'required'
    for (const sentence of trimmed.split(/(?<=[.!?;])\s+/)) {
      const importance = mode === 'nice' || NICE_RE.test(sentence) ? 'nice' : 'required'
      let hay = ` ${normalizeSkill(sentence)} `
      for (const [phrase, skill] of phraseList) {
        if (!hay.includes(` ${phrase} `)) continue
        hay = hay.split(` ${phrase} `).join('  ') // consume so shorter phrases inside do not match again
        if (found.get(skill) !== 'required') found.set(skill, importance)
      }
      for (const [word, re] of Object.entries(CASE_SENSITIVE)) {
        const skill = lookup(word)
        if (skill && re.test(sentence) && found.get(skill) !== 'required') found.set(skill, importance)
      }
    }
  }
  return { role: extractRole(source), skills: [...found].map(([name, importance]) => ({ name, importance })) }
}

// --- Result building -----------------------------------------------------------------
const byRating = (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || (b.reviewCount ?? -1) - (a.reviewCount ?? -1) || a.title.localeCompare(b.title)

function recommendCourses(missing, weights) {
  if (!missing.length) return []
  const wanted = new Map(missing.map((s) => [normalizeSkill(s), s]))
  const pool = getAllCourses().map((course) => {
    const covers = []
    for (const s of course.skills) {
      const name = wanted.get(normalizeSkill(s))
      if (name && !covers.includes(name)) covers.push(name)
    }
    return { course, covers }
  }).filter((x) => x.covers.length)

  const uncovered = new Set(missing)
  const picked = []
  while (picked.length < MAX_COURSES && uncovered.size && pool.length) {
    let best = null
    let bestGain = 0
    for (const x of pool) {
      const gain = x.covers.reduce((sum, s) => sum + (uncovered.has(s) ? weights.get(s) : 0), 0)
      if (gain > bestGain || (gain === bestGain && gain > 0 && byRating(x.course, best.course) < 0)) {
        best = x
        bestGain = gain
      }
    }
    if (!best) break
    picked.push(best)
    pool.splice(pool.indexOf(best), 1)
    for (const s of best.covers) uncovered.delete(s)
  }
  const order = new Map(missing.map((s, i) => [s, i]))
  return picked.map(({ course, covers }) => ({ course, covers: [...covers].sort((a, b) => order.get(a) - order.get(b)) }))
}

function buildResult({ role, skills }, haveSkills, source) {
  const haveList = (Array.isArray(haveSkills) ? haveSkills : []).filter((s) => typeof s === 'string' && s.trim())
  const haveMatched = new Set(haveList.map(matchSkill).filter(Boolean))
  const haveRaw = new Set(haveList.map(normalizeSkill))

  const out = []
  const seen = new Set()
  for (const s of skills) {
    const key = normalizeSkill(s.name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    const matched = matchSkill(s.name)
    const have = matched ? haveMatched.has(matched) || haveRaw.has(normalizeSkill(matched)) : haveRaw.has(key)
    out.push({ name: s.name, importance: s.importance === 'nice' ? 'nice' : 'required', matched, have })
  }

  const importanceOf = new Map()
  for (const s of out) {
    if (s.matched && importanceOf.get(s.matched) !== 'required') importanceOf.set(s.matched, s.importance)
  }
  const have = []
  const missingRequired = []
  const missingNice = []
  const unmatched = []
  for (const s of out) {
    if (!s.matched) {
      if (!unmatched.includes(s.name)) unmatched.push(s.name)
      continue
    }
    if (have.includes(s.matched) || missingRequired.includes(s.matched) || missingNice.includes(s.matched)) continue
    if (s.have) have.push(s.matched)
    else if (importanceOf.get(s.matched) === 'required') missingRequired.push(s.matched)
    else missingNice.push(s.matched)
  }
  const missing = [...missingRequired, ...missingNice]
  const weights = new Map(missing.map((m) => [m, importanceOf.get(m) === 'required' ? 2 : 1]))
  return {
    source,
    notice: source === 'basic' ? FALLBACK_NOTICE : null,
    role: typeof role === 'string' && role.trim() ? role.trim() : null,
    skills: out,
    have,
    missing,
    unmatched,
    courses: recommendCourses(missing, weights),
  }
}

function abortError() {
  try {
    return new DOMException('The analysis was cancelled.', 'AbortError')
  } catch {
    const err = new Error('The analysis was cancelled.')
    err.name = 'AbortError'
    return err
  }
}

function isValidAiPayload(data) {
  return data && typeof data === 'object' && Array.isArray(data.skills) &&
    data.skills.every((s) => s && typeof s.name === 'string' && (s.importance === 'required' || s.importance === 'nice'))
}

async function callApi(text, signal, timeoutMs) {
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener?.('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), Math.max(1, Number(timeoutMs) || 20000))
  try {
    const res = await fetch('/api/skill-gap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    })
    if (res.status !== 200) return null
    const data = await res.json()
    return isValidAiPayload(data) ? data : null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener?.('abort', onAbort)
  }
}

export async function analyzeJob(text, options = {}) {
  warnUnknownKeys('analyzeJob', options, ANALYZE_KEYS)
  const { haveSkills = [], signal, timeoutMs = 20000 } = options ?? {}
  const clean = String(text ?? '').trim()
  if (clean.length < MIN_JOB_TEXT) throw new Error('Paste at least a few sentences of the job description.')
  if (clean.length > MAX_JOB_TEXT) throw new Error(`That job description is too long (max ${MAX_JOB_TEXT} characters).`)
  if (signal?.aborted) throw abortError()

  let ai = null
  try {
    ai = await callApi(clean, signal, timeoutMs)
  } catch {
    ai = null
  }
  if (signal?.aborted) throw abortError()
  if (ai) return buildResult(ai, haveSkills, 'ai')
  return buildResult(extractSkillsBasic(clean), haveSkills, 'basic')
}

/** Skills of the completed courses in a progress map, most frequent first (pure). */
export function getUserSkills(progressMap) {
  if (!progressMap || typeof progressMap !== 'object') return []
  const counts = new Map()
  const courses = new Map(getAllCourses().map((c) => [c.id, c]))
  for (const [courseId, entry] of Object.entries(progressMap)) {
    if (entry?.status !== 'completed') continue
    const course = courses.get(courseId)
    if (!course) continue
    for (const s of course.skills) counts.set(s, (counts.get(s) || 0) + 1)
  }
  // Stable sort keeps first-seen order for equal counts.
  return [...counts].sort((a, b) => b[1] - a[1]).map(([s]) => s)
}
