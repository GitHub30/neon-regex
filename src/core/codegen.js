/**
 * Code Generator (12 languages, Match / Substitution / Extraction modes)
 * and Pro Unit Test Code Exporter (7 testing frameworks).
 */

function escapeDoubleQuoted(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

function escapeSingleQuoted(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

function escapeJsRegexLiteral(pattern) {
  return String(pattern ?? '').replace(/(^|[^\\])\//g, '$1\\/').replace(/\n/g, '\\n') || '(?:)';
}

export const CODEGEN_LANGUAGES = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'php', label: 'PHP (PCRE2)' },
  { id: 'go', label: 'Go (RE2)' },
  { id: 'java', label: 'Java' },
  { id: 'csharp', label: 'C# (.NET)' },
  { id: 'rust', label: 'Rust' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'swift', label: 'Swift' },
  { id: 'kotlin', label: 'Kotlin' },
  { id: 'bash', label: 'Bash (grep / sed)' },
];

export function generateCode(langId, { pattern, flags, text, mode = 'match', substitution = '' }) {
  const pat = String(pattern || '');
  const fl = String(flags || '');
  const sample = String(text || '').slice(0, 600);
  const sub = String(substitution || '');
  const isGlobal = fl.includes('g');
  const jsFlags = [...new Set(fl.split('').filter((c) => 'gimsuvyd'.includes(c)))].join('');

  switch (langId) {
    case 'javascript': {
      const lit = `/${escapeJsRegexLiteral(pat)}/${jsFlags}`;
      if (mode === 'substitution') {
        return `const regex = ${lit};\nconst input = ${JSON.stringify(sample)};\nconst replacement = ${JSON.stringify(sub)};\n\nconst result = input.replace(regex, replacement);\nconsole.log(result);\n`;
      }
      if (isGlobal) {
        return `const regex = ${lit};\nconst input = ${JSON.stringify(sample)};\n\nfor (const match of input.matchAll(regex)) {\n  console.log({ match: match[0], index: match.index, groups: match.slice(1), named: match.groups });\n}\n`;
      }
      return `const regex = ${lit};\nconst input = ${JSON.stringify(sample)};\n\nconst match = regex.exec(input);\nif (match) {\n  console.log({ match: match[0], index: match.index, groups: match.slice(1), named: match.groups });\n}\n`;
    }

    case 'typescript': {
      const lit = `/${escapeJsRegexLiteral(pat)}/${jsFlags}`;
      if (mode === 'substitution') {
        return `const regex: RegExp = ${lit};\nconst input: string = ${JSON.stringify(sample)};\nconst result: string = input.replace(regex, ${JSON.stringify(sub)});\nconsole.log(result);\n`;
      }
      return `const regex: RegExp = ${lit};\nconst input: string = ${JSON.stringify(sample)};\n\nconst matches: RegExpMatchArray[] = Array.from(input.matchAll(${isGlobal ? 'regex' : `new RegExp(regex.source, regex.flags + 'g')`}));\nfor (const m of matches) {\n  console.log(m[0], m.index, m.groups);\n}\n`;
    }

    case 'python': {
      const pyFlags = [];
      if (fl.includes('i')) pyFlags.push('re.IGNORECASE');
      if (fl.includes('m')) pyFlags.push('re.MULTILINE');
      if (fl.includes('s')) pyFlags.push('re.DOTALL');
      if (fl.includes('x')) pyFlags.push('re.VERBOSE');
      const flagArg = pyFlags.length ? `, ${pyFlags.join(' | ')}` : '';
      const rawPat = pat.replace(/"""/g, '\\"\\"\\"');
      const pySub = sub.replace(/\$(\d+)/g, '\\g<$1>').replace(/\$<([^>]+)>/g, '\\g<$1>');
      if (mode === 'substitution') {
        return `import re\n\npattern = re.compile(r"""${rawPat}"""${flagArg})\ntext = ${JSON.stringify(sample)}\n\nresult = pattern.sub(${JSON.stringify(pySub)}, text${isGlobal ? '' : ', count=1'})\nprint(result)\n`;
      }
      return `import re\n\npattern = re.compile(r"""${rawPat}"""${flagArg})\ntext = ${JSON.stringify(sample)}\n\nfor match in pattern.finditer(text):\n    print(f"Match at {match.span()}: {match.group(0)!r}")\n    if match.groups():\n        print("  Groups:", match.groups())\n    if match.groupdict():\n        print("  Named:", match.groupdict())\n`;
    }

    case 'php': {
      const phpFlags = [...new Set(fl.split('').filter((c) => 'imsxuUJA'.includes(c)))].join('');
      const escaped = escapeSingleQuoted(pat.replace(/\//g, '\\/'));
      if (mode === 'substitution') {
        return `<?php\n$pattern = '/${escaped}/${phpFlags}';\n$input = '${escapeSingleQuoted(sample)}';\n$replacement = '${escapeSingleQuoted(sub)}';\n\n$result = preg_replace($pattern, $replacement, $input${isGlobal ? '' : ', 1'});\necho $result;\n`;
      }
      const fn = isGlobal ? 'preg_match_all' : 'preg_match';
      return `<?php\n$pattern = '/${escaped}/${phpFlags}';\n$input = '${escapeSingleQuoted(sample)}';\n\n${fn}($pattern, $input, $matches, PREG_OFFSET_CAPTURE);\nvar_dump($matches);\n`;
    }

    case 'go': {
      const goInline = [...new Set(fl.split('').filter((c) => 'imsU'.includes(c)))].join('');
      const goPat = (goInline ? `(?${goInline})` : '') + pat.replace(/\(\?<([A-Za-z_]\w*)>/g, '(?P<$1>');
      const literal = goPat.includes('`') ? `"${escapeDoubleQuoted(goPat)}"` : `\`${goPat}\``;
      if (mode === 'substitution') {
        return `package main\n\nimport (\n\t"fmt"\n\t"regexp"\n)\n\nfunc main() {\n\tre := regexp.MustCompile(${literal})\n\tinput := "${escapeDoubleQuoted(sample)}"\n\tresult := re.ReplaceAllString(input, "${escapeDoubleQuoted(sub)}")\n\tfmt.Println(result)\n}\n`;
      }
      return `package main\n\nimport (\n\t"fmt"\n\t"regexp"\n)\n\nfunc main() {\n\tre := regexp.MustCompile(${literal})\n\tinput := "${escapeDoubleQuoted(sample)}"\n\tfor i, m := range re.FindAllStringSubmatch(input, ${isGlobal ? '-1' : '1'}) {\n\t\tfmt.Printf("Match %d: %q\\n", i+1, m)\n\t}\n}\n`;
    }

    case 'java': {
      const jFlags = [];
      if (fl.includes('i')) jFlags.push('Pattern.CASE_INSENSITIVE');
      if (fl.includes('m')) jFlags.push('Pattern.MULTILINE');
      if (fl.includes('s')) jFlags.push('Pattern.DOTALL');
      if (fl.includes('x')) jFlags.push('Pattern.COMMENTS');
      const flagArg = jFlags.length ? `, ${jFlags.join(' | ')}` : '';
      if (mode === 'substitution') {
        return `import java.util.regex.*;\n\npublic class RegexDemo {\n    public static void main(String[] args) {\n        Pattern pattern = Pattern.compile("${escapeDoubleQuoted(pat)}"${flagArg});\n        String input = "${escapeDoubleQuoted(sample)}";\n        String result = pattern.matcher(input).${isGlobal ? 'replaceAll' : 'replaceFirst'}("${escapeDoubleQuoted(sub)}");\n        System.out.println(result);\n    }\n}\n`;
      }
      return `import java.util.regex.*;\n\npublic class RegexDemo {\n    public static void main(String[] args) {\n        Pattern pattern = Pattern.compile("${escapeDoubleQuoted(pat)}"${flagArg});\n        Matcher matcher = pattern.matcher("${escapeDoubleQuoted(sample)}");\n        while (matcher.find()) {\n            System.out.printf("Match [%d..%d]: %s%n", matcher.start(), matcher.end(), matcher.group(0));\n        }\n    }\n}\n`;
    }

    case 'csharp': {
      const csFlags = [];
      if (fl.includes('i')) csFlags.push('RegexOptions.IgnoreCase');
      if (fl.includes('m')) csFlags.push('RegexOptions.Multiline');
      if (fl.includes('s')) csFlags.push('RegexOptions.Singleline');
      if (fl.includes('x')) csFlags.push('RegexOptions.IgnorePatternWhitespace');
      const flagArg = csFlags.length ? `, ${csFlags.join(' | ')}` : '';
      const verbatim = pat.replace(/"/g, '""');
      if (mode === 'substitution') {
        return `using System;\nusing System.Text.RegularExpressions;\n\nvar regex = new Regex(@"${verbatim}"${flagArg});\nvar input = "${escapeDoubleQuoted(sample)}";\nvar result = regex.Replace(input, "${escapeDoubleQuoted(sub)}");\nConsole.WriteLine(result);\n`;
      }
      return `using System;\nusing System.Text.RegularExpressions;\n\nvar regex = new Regex(@"${verbatim}"${flagArg});\nvar input = "${escapeDoubleQuoted(sample)}";\nforeach (Match m in regex.Matches(input))\n{\n    Console.WriteLine($"Match [{m.Index}..{m.Index + m.Length}]: {m.Value}");\n}\n`;
    }

    case 'rust': {
      const rInline = [...new Set(fl.split('').filter((c) => 'imsxU'.includes(c)))].join('');
      const rPat = (rInline ? `(?${rInline})` : '') + pat;
      let hashes = '#';
      while (rPat.includes(`"${hashes}`)) hashes += '#';
      if (mode === 'substitution') {
        return `use regex::Regex;\n\nfn main() {\n    let re = Regex::new(r${hashes}"${rPat}"${hashes}).expect("valid regex");\n    let input = "${escapeDoubleQuoted(sample)}";\n    let result = re.${isGlobal ? 'replace_all' : 'replace'}(input, "${escapeDoubleQuoted(sub)}");\n    println!("{}", result);\n}\n`;
      }
      return `use regex::Regex;\n\nfn main() {\n    let re = Regex::new(r${hashes}"${rPat}"${hashes}).expect("valid regex");\n    let input = "${escapeDoubleQuoted(sample)}";\n    for cap in re.captures_iter(input) {\n        println!("Match: {:?}", &cap[0]);\n    }\n}\n`;
    }

    case 'ruby': {
      const rbFlags = [...new Set(fl.split('').filter((c) => 'imx'.includes(c)))].join('');
      if (mode === 'substitution') {
        return `regex = /${escapeJsRegexLiteral(pat)}/${rbFlags}\ninput = "${escapeDoubleQuoted(sample)}"\nputs input.${isGlobal ? 'gsub' : 'sub'}(regex, "${escapeDoubleQuoted(sub.replace(/\$(\d+)/g, '\\\\$1'))}")\n`;
      }
      return `regex = /${escapeJsRegexLiteral(pat)}/${rbFlags}\ninput = "${escapeDoubleQuoted(sample)}"\ninput.scan(regex) { |m| p m }\n`;
    }

    case 'swift':
      return `import Foundation\n\nlet pattern = #"${pat}"#\nlet input = "${escapeDoubleQuoted(sample)}"\nlet regex = try Regex(pattern)${fl.includes('i') ? '.ignoresCase()' : ''}\n${mode === 'substitution' ? `let result = input.replacing(regex, with: "${escapeDoubleQuoted(sub)}")\nprint(result)` : `for match in input.matches(of: regex) {\n    print(input[match.range])\n}`}\n`;

    case 'kotlin':
      return `val regex = Regex("""${pat}""")\nval input = "${escapeDoubleQuoted(sample)}"\n${mode === 'substitution' ? `println(regex.${isGlobal ? 'replace' : 'replaceFirst'}(input, "${escapeDoubleQuoted(sub)}"))` : `regex.findAll(input).forEach { println("Match \${it.range}: \${it.value}") }`}\n`;

    case 'bash': {
      const safePat = pat.replace(/'/g, "'\\''");
      const safeSub = sub.replace(/'/g, "'\\''").replace(/\//g, '\\/');
      if (mode === 'substitution') {
        return `printf '%s\\n' '${sample.replace(/'/g, "'\\''")}' | sed -E 's/${safePat.replace(/\//g, '\\/')}/${safeSub}/${isGlobal ? 'g' : ''}${fl.includes('i') ? 'I' : ''}'\n`;
      }
      return `printf '%s\\n' '${sample.replace(/'/g, "'\\''")}' | grep -oP${fl.includes('i') ? 'i' : ''} '${safePat}'\n`;
    }

    default:
      return '';
  }
}

export const UNIT_TEST_FRAMEWORKS = [
  { id: 'vitest', label: 'JavaScript (Vitest / Jest)', ext: 'test.js' },
  { id: 'pytest', label: 'Python (pytest)', ext: 'py' },
  { id: 'phpunit', label: 'PHP (PHPUnit)', ext: 'php' },
  { id: 'gotest', label: 'Go (testing)', ext: 'go' },
  { id: 'junit5', label: 'Java (JUnit 5)', ext: 'java' },
  { id: 'xunit', label: 'C# (xUnit)', ext: 'cs' },
  { id: 'rusttest', label: 'Rust (#[test])', ext: 'rs' },
];

export function exportUnitTestsAsCode(frameworkId, { pattern, flags, tests, substitution = '' }) {
  const pat = String(pattern || '');
  const fl = String(flags || '');
  const list = Array.isArray(tests) ? tests : [];
  const jsFlags = [...new Set(fl.split('').filter((c) => 'gimsuvyd'.includes(c)))].join('').replace('g', '');

  switch (frameworkId) {
    case 'vitest': {
      const cases = list.map((tc, i) => {
        const title = JSON.stringify(tc.title || `Case #${i + 1}`);
        const inp = JSON.stringify(tc.input || '');
        const exp = JSON.stringify(tc.expected || '');
        if (tc.target === 'regex' && tc.assertion === 'notMatches') {
          return `  it(${title}, () => {\n    expect(regex.test(${inp})).toBe(false);\n  });`;
        }
        if (tc.target === 'regex' && tc.assertion === 'countEquals') {
          return `  it(${title}, () => {\n    expect(Array.from(${inp}.matchAll(new RegExp(regex.source, '${jsFlags}g'))).length).toBe(${Number(tc.expected) || 0});\n  });`;
        }
        if (tc.target === 'group') {
          const ref = /^\d+$/.test(String(tc.groupRef || '1'))
            ? `m?.[${Number(tc.groupRef || '1')}]`
            : `m?.groups?.[${JSON.stringify(tc.groupRef)}]`;
          return `  it(${title}, () => {\n    const m = ${inp}.match(regex);\n    expect(${ref}).toBe(${exp});\n  });`;
        }
        if (tc.target === 'substitution') {
          const tpl = JSON.stringify(tc.substitution ?? substitution);
          return `  it(${title}, () => {\n    expect(${inp}.replace(new RegExp(regex.source, '${jsFlags}g'), ${tpl})).toBe(${exp});\n  });`;
        }
        if (tc.target === 'fullMatch') {
          return `  it(${title}, () => {\n    const m = ${inp}.match(regex);\n    expect(m?.[0]).${tc.assertion === 'contains' ? 'toContain' : 'toBe'}(${exp});\n  });`;
        }
        return `  it(${title}, () => {\n    expect(regex.test(${inp})).toBe(true);\n  });`;
      });
      return `import { describe, it, expect } from 'vitest';\n\nconst regex = /${escapeJsRegexLiteral(pat)}/${jsFlags};\n\ndescribe('Regex Unit Tests', () => {\n${cases.join('\n\n')}\n});\n`;
    }

    case 'pytest': {
      const pyFlags = [];
      if (fl.includes('i')) pyFlags.push('re.IGNORECASE');
      if (fl.includes('m')) pyFlags.push('re.MULTILINE');
      if (fl.includes('s')) pyFlags.push('re.DOTALL');
      if (fl.includes('x')) pyFlags.push('re.VERBOSE');
      const flagArg = pyFlags.length ? `, ${pyFlags.join(' | ')}` : '';
      const cases = list.map((tc, i) => {
        const inp = JSON.stringify(tc.input || '');
        const exp = JSON.stringify(tc.expected || '');
        const fn = `def test_case_${i + 1}():`;
        if (tc.target === 'regex' && tc.assertion === 'notMatches') {
          return `${fn}\n    assert PATTERN.search(${inp}) is None`;
        }
        if (tc.target === 'group') {
          const ref = /^\d+$/.test(String(tc.groupRef || '1')) ? Number(tc.groupRef || '1') : JSON.stringify(tc.groupRef);
          return `${fn}\n    m = PATTERN.search(${inp})\n    assert m is not None and m.group(${ref}) == ${exp}`;
        }
        if (tc.target === 'fullMatch') {
          return `${fn}\n    m = PATTERN.search(${inp})\n    assert m is not None and m.group(0) == ${exp}`;
        }
        return `${fn}\n    assert PATTERN.search(${inp}) is not None`;
      });
      return `import re\n\nPATTERN = re.compile(r"""${pat.replace(/"""/g, '\\"\\"\\"')}"""${flagArg})\n\n${cases.join('\n\n')}\n`;
    }

    case 'phpunit': {
      const phpFlags = [...new Set(fl.split('').filter((c) => 'imsxuUJA'.includes(c)))].join('');
      const escPat = escapeSingleQuoted(pat.replace(/\//g, '\\/'));
      const cases = list.map((tc, i) => {
        const inp = escapeSingleQuoted(tc.input || '');
        if (tc.target === 'regex' && tc.assertion === 'notMatches') {
          return `    public function testCase${i + 1}(): void {\n        $this->assertDoesNotMatchRegularExpression(self::PATTERN, '${inp}');\n    }`;
        }
        return `    public function testCase${i + 1}(): void {\n        $this->assertMatchesRegularExpression(self::PATTERN, '${inp}');\n    }`;
      });
      return `<?php\nuse PHPUnit\\Framework\\TestCase;\n\nfinal class RegexPatternTest extends TestCase {\n    private const PATTERN = '/${escPat}/${phpFlags}';\n\n${cases.join('\n\n')}\n}\n`;
    }

    case 'gotest': {
      const lit = pat.includes('`') ? `"${escapeDoubleQuoted(pat)}"` : `\`${pat}\``;
      const cases = list.map((tc, i) => {
        const want = !(tc.target === 'regex' && tc.assertion === 'notMatches');
        return `\t\t{name: "case_${i + 1}", input: "${escapeDoubleQuoted(tc.input || '')}", wantMatch: ${want}},`;
      });
      return `package regex_test\n\nimport (\n\t"regexp"\n\t"testing"\n)\n\nfunc TestRegexPattern(t *testing.T) {\n\tre := regexp.MustCompile(${lit})\n\tcases := []struct {\n\t\tname      string\n\t\tinput     string\n\t\twantMatch bool\n\t}{\n${cases.join('\n')}\n\t}\n\tfor _, tc := range cases {\n\t\tt.Run(tc.name, func(t *testing.T) {\n\t\t\tif got := re.MatchString(tc.input); got != tc.wantMatch {\n\t\t\t\tt.Fatalf("got %v, want %v for %q", got, tc.wantMatch, tc.input)\n\t\t\t}\n\t\t})\n\t}\n}\n`;
    }

    case 'junit5': {
      const cases = list.map((tc, i) => {
        const notMatch = tc.target === 'regex' && tc.assertion === 'notMatches';
        return `    @Test void case${i + 1}() {\n        ${notMatch ? 'assertFalse' : 'assertTrue'}(PATTERN.matcher("${escapeDoubleQuoted(tc.input || '')}").find());\n    }`;
      });
      return `import org.junit.jupiter.api.Test;\nimport java.util.regex.Pattern;\nimport static org.junit.jupiter.api.Assertions.*;\n\nclass RegexPatternTest {\n    static final Pattern PATTERN = Pattern.compile("${escapeDoubleQuoted(pat)}");\n\n${cases.join('\n\n')}\n}\n`;
    }

    case 'xunit': {
      const cases = list.map((tc, i) => {
        const notMatch = tc.target === 'regex' && tc.assertion === 'notMatches';
        return `    [Fact] public void Case${i + 1}() => Assert.${notMatch ? 'False' : 'True'}(Pattern.IsMatch("${escapeDoubleQuoted(tc.input || '')}"));`;
      });
      return `using System.Text.RegularExpressions;\nusing Xunit;\n\npublic class RegexPatternTests {\n    private static readonly Regex Pattern = new(@"${pat.replace(/"/g, '""')}");\n\n${cases.join('\n')}\n}\n`;
    }

    case 'rusttest': {
      const cases = list.map((tc, i) => {
        const notMatch = tc.target === 'regex' && tc.assertion === 'notMatches';
        return `    #[test]\n    fn case_${i + 1}() {\n        let re = Regex::new(PATTERN).unwrap();\n        assert!(${notMatch ? '!' : ''}re.is_match("${escapeDoubleQuoted(tc.input || '')}"));\n    }`;
      });
      return `#[cfg(test)]\nmod tests {\n    use regex::Regex;\n    const PATTERN: &str = r#"${pat}"#;\n\n${cases.join('\n\n')}\n}\n`;
    }

    default:
      return '';
  }
}
