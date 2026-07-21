const { describe, beforeEach, it } = require('mocha')
const { expect, assert } = require('chai')
const chaiJestSnapshot = require('chai-jest-snapshot')
const source = require('unist-util-source')
const visit = require('unist-util-visit')
const { parser } = require('../')

require('chai')
  .use(chaiJestSnapshot)
  .should()

describe('<message>', () => {
  beforeEach(function () {
    chaiJestSnapshot.configureUsingMochaContext(this)
  })
  describe('<summary>', () => {
    it('parses summary with no scope', () => {
      const parsed = parser('fix: a really weird bug')
      parsed.should.matchSnapshot()
    })
    it('parses summary with scope', () => {
      const parsed = parser('feat(parser): add support for scopes')
      parsed.should.matchSnapshot()
    })
    it('parses breaking change marker', () => {
      let parsed = parser('feat!: add support for scopes')
      parsed.should.matchSnapshot()
      parsed = parser('feat(http parser)!: add support for scopes')
      parsed.should.matchSnapshot()
    })
    it('parses summary with multiple spaces after separator', () => {
      const parsed = parser('feat(tree):    add whitespace node')
      parsed.should.matchSnapshot()
    })
    it('parses summary without spaces after separator', () => {
      const parsed = parser('feat(tree):no whitespaces here')
      parsed.should.matchSnapshot()
    })
    it('throws error when ":" token is missing', () => {
      expect(() => {
        parser('feat add support for scopes')
      }).to.throw("unexpected token ' ' at 1:5, valid tokens [(, !, :]")
      expect(() => {
        parser('feat( foo ) add support for scopes')
      }).to.throw("unexpected token ' ' at 1:12, valid tokens [!, :]")
      expect(() => {
        parser('feat(bar)! add support for breaking change')
      }).to.throw("unexpected token ' ' at 1:11, valid tokens [:]")
    })
    it('throws error when closing ")" token is missing', () => {
      expect(() => {
        parser('feat(foo: add support for scopes')
      }).to.throw('unexpected token EOF at 1:33, valid tokens [)]')
    })
    it('contains valid positions for summary with scope', () => {
      assertNodePositions('feat(parser): add support for scopes')
    })
  })
  describe('<footer>', () => {
    it('parses simple token/separator/value form of footer', () => {
      const parsed = parser('fix: address major bug\nAuthor: @byCedric')
      parsed.should.matchSnapshot()
    })
    it('parses commit summary footer', () => {
      const parsed = parser('chore: contains multiple commits\nfix(parser): address bug with parser')
      parsed.should.matchSnapshot()
    })
    it('parses commit summary footer, with breaking change marker', () => {
      const parsed = parser('chore: contains multiple commits\nfeat(parser)!: address bug with parser')
      parsed.should.matchSnapshot()
    })
    it('parses BREAKING CHANGE literal as <token>', () => {
      let parsed = parser('fix: address major bug\nBREAKING CHANGE: this change is breaking')
      parsed.should.matchSnapshot()
      parsed = parser('fix: address major bug\nBREAKING-CHANGE: this change is breaking')
      parsed.should.matchSnapshot()
    })
    it('supports multiline BREAKING CHANGES, via continuation', () => {
      const parsed = parser('fix: address major bug\nBREAKING CHANGE: first line of breaking change\n second line of breaking change\n third line of breaking change')
      parsed.should.matchSnapshot()
    })
    it('contains valid positions for multiline BREAKING CHANGES, via continuation', () => {
      assertNodePositions('fix: address major bug\nBREAKING CHANGE: first line of breaking change\n second line of breaking change\n third line of breaking change')
    })
    it('parses footer tokens with multiple whitespaces after separator', () => {
      const parsed = parser('fix: some stuff\n\nExternal-Id:    1337')
      parsed.should.matchSnapshot()
    })
    it('parses footer tokens without whitespaces after separator', () => {
      const parsed = parser('fix: some stuff\n\nExternal-Id:1337')
      parsed.should.matchSnapshot()
    })
  })
  describe('<summary>, <newline>*, <body>', () => {
    it('treats multiple newline between body and summary as optional', () => {
      const parsed = parser('fix: address major bug\nthis is a free form body of text')
      parsed.should.matchSnapshot()
    })
    it('allows for multiple newlines between summary and body', () => {
      const parsed = parser('fix: address major bug\n\nthis is a free form body of text')
      parsed.should.matchSnapshot()
    })
    it('contains valid positions for multiple newlines between summary and body', () => {
      assertNodePositions('fix: address major bug\n\nthis is a free form body of text')
    })
  })
  describe('<body>', () => {
    it('parses BREAKING CHANGE at start of body', () => {
      const parsed = parser('feat: breaking change\n\nBREAKING CHANGE: introduces breaking change\nsecond line')
      parsed.should.matchSnapshot()
    })
    it('treats a line starting with nested parens as <text>, not a <scope>', () => {
      const parsed = parser('fix: address major bug\n\nfoo(bar(1))')
      expect(bodyChildren(parsed)).to.deep.equal([['text', 'foo(bar(1))']])
    })
    it('treats a line starting with an unterminated paren as <text>', () => {
      // https://github.com/conventional-commits/parser/pull/48
      const parsed = parser('fix(foo): some renovate commit\n\nfoo(\n)')
      expect(bodyChildren(parsed)).to.deep.equal([['text', 'foo('], ['newline', '\n'], ['text', ')']])
    })
    it('still parses footers after such a line', () => {
      const parsed = parser('fix: address major bug\n\nz.array(z.boolean())\n\nRefs #392')
      expect(bodyChildren(parsed)).to.deep.equal([['text', 'z.array(z.boolean())']])
      expect(parsed.children.filter(c => c.type === 'footer')).to.have.lengthOf(1)
    })
    it('contains valid positions for a line starting with nested parens', () => {
      assertNodePositions('fix: address major bug\n\nfoo(bar(1))')
    })
    it('still throws for nested parens in a <summary> scope', () => {
      // <scope> ::= 1*<any UTF8-octets except newline or parens>, so this is
      // a genuine syntax error, unlike the same characters in a <body>.
      expect(() => {
        parser('fix(a(b)): x')
      }).to.throw("unexpected token '(' at 1:6, valid tokens [)]")
    })
  })
  describe('<body>, <newline>*, <footer>+', () => {
    it('parses footer after body', () => {
      const parsed = parser('fix: address major bug\n\nthis is a free form body of text\nAuthor: @bcoe\nRefs #392')
      parsed.should.matchSnapshot()
    })
    it('parses footer after body containing BREAKING CHANGE', () => {
      const parsed = parser('fix: address major bug\n\nBREAKING CHANGE: this is breaking.\nthis is a free form body of text\nAuthor: @bcoe\nRefs #392')
      parsed.should.matchSnapshot()
    })
    it('parses BREAKING CHANGE footers with higher precedence than body', () => {
      const parsed = parser('fix: address major bug\n\nBREAKING CHANGE: this is breaking.\n\nAuthor: @bcoe\nRefs #392')
      parsed.should.matchSnapshot()
    })
    it('parses footer after multi-line body', () => {
      const parsed = parser('fix: address major bug\n\nthis is the first line of the body\n\nthis is the second line of body\n\nAuthor: @bcoe\nRefs #392')
      parsed.should.matchSnapshot()
    })
    it('contains valid positions for footer after multi-line body', () => {
      assertNodePositions('fix: address major bug\n\nthis is the first line of the body\n\nthis is the second line of body\n\nAuthor: @bcoe\nRefs #392')
    })
  })
})

function bodyChildren (parsed) {
  const body = parsed.children.find(node => node.type === 'body')
  return body ? body.children.map(node => [node.type, node.value]) : []
}

function assertNodePositions (text) {
  visit(parser(text), node => {
    if (node.children) return
    const valueByPoint = source(node, text)
    const valueByOffset = text.substring(node.position.start.offset, node.position.end.offset)
    assert.strictEqual(valueByPoint, node.value, `line:column value doesn't match "${node.type}", received "${valueByPoint}"`)
    assert.strictEqual(valueByOffset, node.value, `offset value doesn't match "${node.type}", received "${valueByOffset}"`)
  })
}
