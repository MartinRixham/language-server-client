(comment) @comment
["ifeq" "ifneq" "ifdef" "ifndef" "else" "endif"] @keyword
["include" "-include" "export" "unexport" "override" "define" "endef"] @keyword
(targets (word) @function)
((targets (word) @keyword) (#match? @keyword "^\\.[A-Z_]+$"))
(variable_assignment name: (word) @property)
(shell_assignment name: (word) @property)
(define_directive name: (word) @property)
(variable_reference (word) @property)
(automatic_variable) @property
(function_call function: _ @function)
(shell_function "shell" @function)
