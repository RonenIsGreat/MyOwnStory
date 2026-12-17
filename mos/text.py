"""Comparing and shortening texts."""
import re


def stem(w):
    w = re.sub(r"['’]s$", "", w)
    for end, rep in (("ies", "y"), ("ing", ""), ("ed", ""), ("es", ""), ("s", "")):
        if w.endswith(end) and len(w) - len(end) >= 3:
            w = w[: -len(end)] + rep
            break
    return w[:-1] if w.endswith("e") and len(w) > 3 else w


STOPWORDS = set("""a about above after again all also always am an and any are around as ask at away back be because been
before being but by can come could did do does doing done down each even ever every feel few first for from get give go
going gone good got had has have he her here hers him his how i if in into is it its just keep know last let like little
long look made make many maybe me mean more most much must my need never new next no not nothing now of off oh on once one
only or other our out over own please put quite really right said say see she should so some something soon still such
take tell than that the their them then there these they thing think this those though through time to too two under until
up us very want was way we well went were what when where which while who why will with without would yes yet you your
remember reply answer smile nod turn walk hand eye voice tonight today tomorrow yesterday""".split())
STOPWORDS |= {stem(w) for w in STOPWORDS}


def tokens(text):
    words = re.findall(r"[^\W_][^\W_'’]*(?:['’]s)?", text.lower())
    return [s for s in (stem(w) for w in words) if len(s) > 1 and s not in STOPWORDS]


def same(a, b, share):
    """Do most of their meaningful words match?"""
    wa, wb = set(tokens(a)), set(tokens(b))
    return bool(wa and wb) and len(wa & wb) >= share * min(len(wa), len(wb))


def clip(text, n):
    """At most n characters, ending with a whole sentence, or else a whole word."""
    if len(text) <= n:
        return text
    cut = text[:n]
    return (cut[: cut.rfind(".") + 1] or cut.rsplit(" ", 1)[0] + "…").strip()


def whole(text, limit):
    """Grammars cut a line at their limit, mid-word: go back to the last full phrase. "" when nothing sensible is left."""
    text = text.strip()
    if len(text) < limit - 2:
        return text
    cut = max(text.rfind(x) for x in (". ", ", ", "; ", " and ", " but ", " with ", " as "))
    return text[:cut].rstrip(" ,;.") if cut > 25 else ""


def trim_unfinished(text):
    """If the model ran out of room mid-sentence, end at the last complete sentence."""
    t = text.rstrip()
    if not t or t[-1] in ".!?\"”’'…*)_~":
        return t
    m = list(re.finditer(r"[.!?…][\"”’*_)]*(?=\s)", t))
    t = t[: m[-1].end()] if m and m[-1].end() > len(t) * 0.4 else t
    last = t.rsplit("\n", 1)[-1]
    return t + '"' if last.count('"') % 2 else t  # cut inside dialogue: close the quote
