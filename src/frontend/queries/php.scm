(comment) @comment
[
  "abstract" "and" "as" "break" "case" "catch" "class" "clone" "const"
  "continue" "declare" "default" "do" "echo" "else" "elseif" "enddeclare"
  "endfor" "endforeach" "endif" "endswitch" "endwhile" "enum" "exit" "extends"
  "final" "finally" "fn" "for" "foreach" "function" "global" "goto" "if"
  "implements" "include" "include_once" "instanceof" "insteadof" "interface"
  "match" "namespace" "new" "or" "print" "private" "protected" "public"
  "readonly" "require" "require_once" "return" "static" "switch" "throw"
  "trait" "try" "unset" "use" "while" "xor" "yield" "yield from"
] @keyword
[(php_tag) (php_end_tag)] @keyword
[(boolean) (null) (relative_scope)] @keyword
((variable_name) @keyword (#eq? @keyword "$this"))
[(integer) (float)] @number

((name) @constant (#match? @constant "^_?[A-Z][A-Z0-9_]+$"))
[(primitive_type) (cast_type) (bottom_type)] @type
(named_type [(name) @type (qualified_name (name) @type)])
(class_declaration name: (name) @type)
(interface_declaration name: (name) @type)
(trait_declaration name: (name) @type)
(enum_declaration name: (name) @type)
(base_clause [(name) @type (qualified_name (name) @type)])
(class_interface_clause [(name) @type (qualified_name (name) @type)])
(use_declaration (name) @type)
(namespace_use_clause [(name) @type (qualified_name (name) @type)])
(object_creation_expression [(name) @type (qualified_name (name) @type)])
(scoped_call_expression scope: [(name) @type (qualified_name (name) @type)])
(scoped_property_access_expression scope: [(name) @type (qualified_name (name) @type)])
(class_constant_access_expression . [(name) @type (qualified_name (name) @type)])
(attribute [(name) @type (qualified_name (name) @type)])

(function_definition name: (name) @function)
(method_declaration name: (name) @function)
(function_call_expression function: [(name) @function (qualified_name (name) @function)])
(scoped_call_expression name: (name) @function)
(member_call_expression name: (name) @function)
(nullsafe_member_call_expression name: (name) @function)

(property_element (variable_name) @property)
(member_access_expression name: (name) @property)
(nullsafe_member_access_expression name: (name) @property)

[
  (string) (encapsed_string) (shell_command_expression)
  (heredoc_start) (heredoc_body) (heredoc_end) (nowdoc_body)
] @string
; Code inside a string.
(encapsed_string [
  (variable_name) (member_access_expression) (subscript_expression)
  (member_call_expression)
] @embedded)
(heredoc_body [
  (variable_name) (member_access_expression) (subscript_expression)
  (member_call_expression)
] @embedded)
