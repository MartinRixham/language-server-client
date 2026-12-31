((identifier) @type (#match? @type "^[A-Z]"))
((identifier) @constant (#match? @constant "^[A-Z][A-Z\\d_]+$"))
((identifier) @constant.builtin (#match? @constant.builtin "^(true|false|null)$"))
(user_type (identifier) @type)
(function_declaration name: (identifier) @function)
(call_expression . (identifier) @function)
(call_expression . (navigation_expression (identifier) @function .))
(annotation) @attribute
(class_parameter (identifier) @property)
[(string_literal) (multiline_string_literal) (character_literal)] @string
(interpolation) @embedded
[(number_literal) (float_literal)] @number
[(line_comment) (block_comment) (shebang)] @comment
[
  "abstract" "actual" "annotation" "as" "as?" "by" "catch" "class" "companion"
  "const" "constructor" "crossinline" "data" "do" "else" "enum" "expect"
  "external" "final" "finally" "for" "fun" "get" "if" "import" "in" "!in"
  "infix" "init" "inline" "inner" "interface" "internal" "is" "!is" "lateinit"
  "noinline" "object" "open" "operator" "out" "override" "package" "private"
  "protected" "public" "return" "return@" "sealed" "set" "super" "super@"
  "suspend" "tailrec" "this" "this@" "throw" "try" "typealias" "val" "value"
  "var" "vararg" "when" "where" "while"
] @keyword
