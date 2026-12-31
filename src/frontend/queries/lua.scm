[(comment) (hash_bang_line)] @comment
[
  "and" "do" "else" "elseif" "end" "for" "function" "goto" "if" "in" "local"
  "not" "or" "repeat" "return" "then" "until" "while"
] @keyword
(break_statement) @keyword
[(nil) (true) (false)] @keyword
((identifier) @keyword (#eq? @keyword "self"))
((identifier) @constant (#match? @constant "^[A-Z][A-Z_0-9]*$"))
(number) @number
(string) @string
(field name: (identifier) @property)
(dot_index_expression field: (identifier) @property)
(function_declaration name: [
  (identifier) @function
  (dot_index_expression field: (identifier) @function)
  (method_index_expression method: (identifier) @function)
])
(function_call name: [
  (identifier) @function
  (dot_index_expression field: (identifier) @function)
  (method_index_expression method: (identifier) @function)
])
