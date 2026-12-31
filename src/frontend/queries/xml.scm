(Comment) @comment
[(STag (Name) @tag) (ETag (Name) @tag) (EmptyElemTag (Name) @tag)]
(Attribute (Name) @property)
(Attribute (AttValue) @string)
[(EntityRef) (CharRef)] @constant
"xml" @keyword
["version" "encoding" "standalone"] @property
[(VersionNum) (EncName)] @string
(PI (PITarget) @keyword)
(doctypedecl "DOCTYPE" @keyword)
(doctypedecl (Name) @type)
(CDSect (CDStart) @keyword)
(CDSect "]]>" @keyword)
