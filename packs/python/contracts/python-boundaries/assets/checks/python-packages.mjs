/** Python standard library module names and common PyPI distribution-to-import mappings. */

export const STDLIB = new Set(`
__future__ _thread abc aifc annotationlib antigravity argparse array ast asynchat asyncio asyncore atexit audioop
base64 bdb binascii bisect builtins bz2 cProfile calendar cgi cgitb chunk cmath cmd code codecs codeop collections
colorsys compileall compression concurrent configparser contextlib contextvars copy copyreg crypt csv ctypes curses
dataclasses datetime dbm decimal difflib dis distutils doctest email encodings ensurepip enum errno faulthandler fcntl
filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip
hashlib heapq hmac html http idlelib imaplib imghdr imp importlib inspect io ipaddress itertools json keyword linecache
locale logging lzma mailbox mailcap marshal math mimetypes mmap modulefinder msilib msvcrt multiprocessing netrc nis
nntplib nt ntpath nturl2path numbers opcode operator optparse os ossaudiodev pathlib pdb pickle pickletools pipes
pkgutil platform plistlib poplib posix posixpath pprint profile profiling pstats pty pwd py_compile pyclbr pydoc
pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors
shelve shlex shutil signal site smtpd smtplib sndhdr socket socketserver spwd sqlite3 ssl stat statistics string
stringprep struct subprocess sunau symtable sys sysconfig syslog tabnanny tarfile telnetlib tempfile termios textwrap
this threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types
typing unicodedata unittest urllib uu uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xdrlib xml
xmlrpc zipapp zipfile zipimport zlib zoneinfo
`.split(/\s+/u).filter((name) => name !== ''));

/** Normalized PyPI distribution names whose top-level import name differs from the distribution name. */
const DIST_TO_IMPORTS = new Map([
  ['apache_airflow', ['airflow']],
  ['attrs', ['attr', 'attrs']],
  ['aws_cdk_lib', ['aws_cdk']],
  ['beautifulsoup4', ['bs4']],
  ['boto3', ['boto3', 'botocore']],
  ['discord_py', ['discord']],
  ['dnspython', ['dns']],
  ['factory_boy', ['factory']],
  ['faiss_cpu', ['faiss']],
  ['faiss_gpu', ['faiss']],
  ['gitpython', ['git']],
  ['google_api_python_client', ['googleapiclient']],
  ['google_auth', ['google']],
  ['google_genai', ['google']],
  ['grpcio', ['grpc']],
  ['hydra_core', ['hydra']],
  ['kafka_python', ['kafka']],
  ['matplotlib', ['matplotlib', 'pylab']],
  ['mysqlclient', ['mysqldb']],
  ['nats_py', ['nats']],
  ['opencv_contrib_python', ['cv2']],
  ['opencv_python', ['cv2']],
  ['opencv_python_headless', ['cv2']],
  ['opensearch_py', ['opensearchpy']],
  ['opentelemetry_api', ['opentelemetry']],
  ['opentelemetry_sdk', ['opentelemetry']],
  ['pillow', ['pil']],
  ['pinecone_client', ['pinecone']],
  ['poetry_core', ['poetry']],
  ['protobuf', ['google']],
  ['psycopg2_binary', ['psycopg2']],
  ['pycryptodome', ['crypto']],
  ['pycryptodomex', ['cryptodome']],
  ['pygithub', ['github']],
  ['pyjwt', ['jwt']],
  ['pymongo', ['bson', 'gridfs', 'pymongo']],
  ['pymupdf', ['fitz', 'pymupdf']],
  ['pynacl', ['nacl']],
  ['pyopenssl', ['openssl']],
  ['pypdf2', ['pypdf2']],
  ['pyserial', ['serial']],
  ['pysocks', ['socks']],
  ['pytest', ['_pytest', 'pytest']],
  ['pytest_xdist', ['xdist']],
  ['python_barcode', ['barcode']],
  ['python_dateutil', ['dateutil']],
  ['python_docx', ['docx']],
  ['python_dotenv', ['dotenv']],
  ['python_gnupg', ['gnupg']],
  ['python_jose', ['jose']],
  ['python_ldap', ['ldap']],
  ['python_levenshtein', ['levenshtein']],
  ['python_magic', ['magic']],
  ['python_multipart', ['multipart', 'python_multipart']],
  ['python_slugify', ['slugify']],
  ['python_snappy', ['snappy']],
  ['python_telegram_bot', ['telegram']],
  ['python_ulid', ['ulid']],
  ['python_whois', ['whois']],
  ['pyusb', ['usb']],
  ['pyyaml', ['yaml']],
  ['ruamel_yaml', ['ruamel']],
  ['scikit_image', ['skimage']],
  ['scikit_learn', ['sklearn']],
  ['setuptools', ['pkg_resources', 'setuptools']],
  ['tortoise_orm', ['tortoise']],
  ['umap_learn', ['umap']],
]);

/**
 * Normalize a PyPI distribution or module name using PEP 503 rules (`-`, `_`, `.` -> `_`, lowercase).
 * @param {{ name: string }} input
 * @returns {string}
 */
export function normalizeName({ name }) {
  return name.trim().toLowerCase().replaceAll(/[-_.]+/gu, '_');
}

/**
 * Top-level import module names (normalized) provided by one declared PyPI distribution name.
 * @param {{ distribution: string }} input
 * @returns {readonly string[]}
 */
export function listProvidedModules({ distribution }) {
  const normalized = normalizeName({ name: distribution });
  const modules = new Set([normalized, ...(DIST_TO_IMPORTS.get(normalized) ?? [])]);

  if (normalized.startsWith('python_') && normalized.length > 'python_'.length) {
    modules.add(normalized.slice('python_'.length));
  }

  if (normalized.endsWith('_py') && normalized.length > '_py'.length) {
    modules.add(normalized.slice(0, -'_py'.length));
  }

  for (const namespace of ['azure', 'backports', 'google', 'jaraco', 'opentelemetry', 'ruamel', 'zope']) {
    if (normalized.startsWith(`${namespace}_`)) {
      modules.add(namespace);
    }
  }

  return [...modules];
}
