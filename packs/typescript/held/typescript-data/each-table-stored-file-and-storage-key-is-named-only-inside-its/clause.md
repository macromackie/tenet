## Each table, stored file and storage key is named only inside its owner's store module, and other code calls the store's functions.

Pack.

A table or key named in two modules has two owners, and a rename finds only one. Other code calls the store's functions
instead.
