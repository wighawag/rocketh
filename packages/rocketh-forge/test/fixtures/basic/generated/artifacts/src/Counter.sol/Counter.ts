export const Artifact_Counter: {
  "contractName": "Counter",
  "sourceName": "src/Counter.sol",
  "abi": [
    {
      "type": "constructor",
      "inputs": [
        {
          "name": "start",
          "type": "uint256",
          "internalType": "uint256"
        },
        {
          "name": "initialOwner",
          "type": "address",
          "internalType": "address"
        }
      ],
      "stateMutability": "nonpayable"
    },
    {
      "type": "function",
      "name": "inc",
      "inputs": [
        {
          "name": "by",
          "type": "uint256",
          "internalType": "uint256"
        }
      ],
      "outputs": [],
      "stateMutability": "nonpayable"
    },
    {
      "type": "function",
      "name": "owner",
      "inputs": [],
      "outputs": [
        {
          "name": "",
          "type": "address",
          "internalType": "address"
        }
      ],
      "stateMutability": "view"
    },
    {
      "type": "function",
      "name": "x",
      "inputs": [],
      "outputs": [
        {
          "name": "",
          "type": "uint256",
          "internalType": "uint256"
        }
      ],
      "stateMutability": "view"
    },
    {
      "type": "event",
      "name": "Incremented",
      "inputs": [
        {
          "name": "by",
          "type": "uint256",
          "indexed": false,
          "internalType": "uint256"
        },
        {
          "name": "newValue",
          "type": "uint256",
          "indexed": false,
          "internalType": "uint256"
        }
      ],
      "anonymous": false
    }
  ],
  "bytecode": "0x608060405234801561000f575f5ffd5b5060405161048e38038061048e8339818101604052810190610031919061010f565b815f819055508060015f6101000a81548173ffffffffffffffffffffffffffffffffffffffff021916908373ffffffffffffffffffffffffffffffffffffffff160217905550505061014d565b5f5ffd5b5f819050919050565b61009481610082565b811461009e575f5ffd5b50565b5f815190506100af8161008b565b92915050565b5f73ffffffffffffffffffffffffffffffffffffffff82169050919050565b5f6100de826100b5565b9050919050565b6100ee816100d4565b81146100f8575f5ffd5b50565b5f81519050610109816100e5565b92915050565b5f5f604083850312156101255761012461007e565b5b5f610132858286016100a1565b9250506020610143858286016100fb565b9150509250929050565b6103348061015a5f395ff3fe608060405234801561000f575f5ffd5b506004361061003f575f3560e01c80630c55699c14610043578063812600df146100615780638da5cb5b1461007d575b5f5ffd5b61004b61009b565b6040516100589190610198565b60405180910390f35b61007b600480360381019061007691906101df565b6100a0565b005b61008561015b565b6040516100929190610249565b60405180910390f35b5f5481565b73__$be1f948b51d7751f24a6f064c9f8548c6c$__63208b31165f54836040518363ffffffff1660e01b81526004016100da929190610271565b602060405180830381865af41580156100f5573d5f5f3e3d5ffd5b505050506040513d601f19601f8201168201806040525081019061011991906102ac565b5f819055507f230c08f549f5f9e591e87490c6c26b3715ba3bdbe74477c4ec927b160763f767815f546040516101509291906102d7565b60405180910390a150565b60015f9054906101000a900473ffffffffffffffffffffffffffffffffffffffff1681565b5f819050919050565b61019281610180565b82525050565b5f6020820190506101ab5f830184610189565b92915050565b5f5ffd5b6101be81610180565b81146101c8575f5ffd5b50565b5f813590506101d9816101b5565b92915050565b5f602082840312156101f4576101f36101b1565b5b5f610201848285016101cb565b91505092915050565b5f73ffffffffffffffffffffffffffffffffffffffff82169050919050565b5f6102338261020a565b9050919050565b61024381610229565b82525050565b5f60208201905061025c5f83018461023a565b92915050565b61026b81610180565b82525050565b5f6040820190506102845f830185610262565b6102916020830184610262565b9392505050565b5f815190506102a6816101b5565b92915050565b5f602082840312156102c1576102c06101b1565b5b5f6102ce84828501610298565b91505092915050565b5f6040820190506102ea5f830185610189565b6102f76020830184610189565b939250505056fea26469706673582212201f96f33ea99b42e739a30460644bfd683e34e6fcb2a4d5c3fcebd5006cbbc99d64736f6c634300081c0033",
  "deployedBytecode": "0x608060405234801561000f575f5ffd5b506004361061003f575f3560e01c80630c55699c14610043578063812600df146100615780638da5cb5b1461007d575b5f5ffd5b61004b61009b565b6040516100589190610198565b60405180910390f35b61007b600480360381019061007691906101df565b6100a0565b005b61008561015b565b6040516100929190610249565b60405180910390f35b5f5481565b73__$be1f948b51d7751f24a6f064c9f8548c6c$__63208b31165f54836040518363ffffffff1660e01b81526004016100da929190610271565b602060405180830381865af41580156100f5573d5f5f3e3d5ffd5b505050506040513d601f19601f8201168201806040525081019061011991906102ac565b5f819055507f230c08f549f5f9e591e87490c6c26b3715ba3bdbe74477c4ec927b160763f767815f546040516101509291906102d7565b60405180910390a150565b60015f9054906101000a900473ffffffffffffffffffffffffffffffffffffffff1681565b5f819050919050565b61019281610180565b82525050565b5f6020820190506101ab5f830184610189565b92915050565b5f5ffd5b6101be81610180565b81146101c8575f5ffd5b50565b5f813590506101d9816101b5565b92915050565b5f602082840312156101f4576101f36101b1565b5b5f610201848285016101cb565b91505092915050565b5f73ffffffffffffffffffffffffffffffffffffffff82169050919050565b5f6102338261020a565b9050919050565b61024381610229565b82525050565b5f60208201905061025c5f83018461023a565b92915050565b61026b81610180565b82525050565b5f6040820190506102845f830185610262565b6102916020830184610262565b9392505050565b5f815190506102a6816101b5565b92915050565b5f602082840312156102c1576102c06101b1565b5b5f6102ce84828501610298565b91505092915050565b5f6040820190506102ea5f830185610189565b6102f76020830184610189565b939250505056fea26469706673582212201f96f33ea99b42e739a30460644bfd683e34e6fcb2a4d5c3fcebd5006cbbc99d64736f6c634300081c0033",
  "linkReferences": {
    "src/Counter.sol": {
      "Increment": [
        {
          "start": 508,
          "length": 20
        }
      ]
    }
  },
  "deployedLinkReferences": {
    "src/Counter.sol": {
      "Increment": [
        {
          "start": 162,
          "length": 20
        }
      ]
    }
  },
  "metadata": "{\"compiler\":{\"version\":\"0.8.28+commit.7893614a\"},\"language\":\"Solidity\",\"output\":{\"abi\":[{\"inputs\":[{\"internalType\":\"uint256\",\"name\":\"start\",\"type\":\"uint256\"},{\"internalType\":\"address\",\"name\":\"initialOwner\",\"type\":\"address\"}],\"stateMutability\":\"nonpayable\",\"type\":\"constructor\"},{\"anonymous\":false,\"inputs\":[{\"indexed\":false,\"internalType\":\"uint256\",\"name\":\"by\",\"type\":\"uint256\"},{\"indexed\":false,\"internalType\":\"uint256\",\"name\":\"newValue\",\"type\":\"uint256\"}],\"name\":\"Incremented\",\"type\":\"event\"},{\"inputs\":[{\"internalType\":\"uint256\",\"name\":\"by\",\"type\":\"uint256\"}],\"name\":\"inc\",\"outputs\":[],\"stateMutability\":\"nonpayable\",\"type\":\"function\"},{\"inputs\":[],\"name\":\"owner\",\"outputs\":[{\"internalType\":\"address\",\"name\":\"\",\"type\":\"address\"}],\"stateMutability\":\"view\",\"type\":\"function\"},{\"inputs\":[],\"name\":\"x\",\"outputs\":[{\"internalType\":\"uint256\",\"name\":\"\",\"type\":\"uint256\"}],\"stateMutability\":\"view\",\"type\":\"function\"}],\"devdoc\":{\"kind\":\"dev\",\"methods\":{},\"title\":\"A counter\",\"version\":1},\"userdoc\":{\"kind\":\"user\",\"methods\":{\"inc(uint256)\":{\"notice\":\"increase the counter\"}},\"version\":1}},\"settings\":{\"compilationTarget\":{\"src/Counter.sol\":\"Counter\"},\"evmVersion\":\"prague\",\"libraries\":{},\"metadata\":{\"bytecodeHash\":\"ipfs\"},\"optimizer\":{\"enabled\":false,\"runs\":200},\"remappings\":[\":fakestd/=lib/fakestd/src/\"]},\"sources\":{\"src/Counter.sol\":{\"keccak256\":\"0xb35c7b0517143f45d51ff7295b3a10c68246d4611e111a82a4da57454d864fe7\",\"license\":\"UNLICENSED\",\"urls\":[\"bzz-raw://32859efad9e2a7f18f86ff911f9a597269de1f4a4d27e00cd3df4cb6d0e53e05\",\"dweb:/ipfs/QmSwqGG19WWK2vhjZtGadrL3REQmFg5ahyBRfHiWNdsuy8\"]}},\"version\":1}",
  "devdoc": {
    "kind": "dev",
    "methods": {},
    "title": "A counter",
    "version": 1
  },
  "userdoc": {
    "kind": "user",
    "methods": {
      "inc(uint256)": {
        "notice": "increase the counter"
      }
    },
    "version": 1
  }
} = {
  "contractName": "Counter",
  "sourceName": "src/Counter.sol",
  "abi": [
    {
      "type": "constructor",
      "inputs": [
        {
          "name": "start",
          "type": "uint256",
          "internalType": "uint256"
        },
        {
          "name": "initialOwner",
          "type": "address",
          "internalType": "address"
        }
      ],
      "stateMutability": "nonpayable"
    },
    {
      "type": "function",
      "name": "inc",
      "inputs": [
        {
          "name": "by",
          "type": "uint256",
          "internalType": "uint256"
        }
      ],
      "outputs": [],
      "stateMutability": "nonpayable"
    },
    {
      "type": "function",
      "name": "owner",
      "inputs": [],
      "outputs": [
        {
          "name": "",
          "type": "address",
          "internalType": "address"
        }
      ],
      "stateMutability": "view"
    },
    {
      "type": "function",
      "name": "x",
      "inputs": [],
      "outputs": [
        {
          "name": "",
          "type": "uint256",
          "internalType": "uint256"
        }
      ],
      "stateMutability": "view"
    },
    {
      "type": "event",
      "name": "Incremented",
      "inputs": [
        {
          "name": "by",
          "type": "uint256",
          "indexed": false,
          "internalType": "uint256"
        },
        {
          "name": "newValue",
          "type": "uint256",
          "indexed": false,
          "internalType": "uint256"
        }
      ],
      "anonymous": false
    }
  ],
  "bytecode": "0x608060405234801561000f575f5ffd5b5060405161048e38038061048e8339818101604052810190610031919061010f565b815f819055508060015f6101000a81548173ffffffffffffffffffffffffffffffffffffffff021916908373ffffffffffffffffffffffffffffffffffffffff160217905550505061014d565b5f5ffd5b5f819050919050565b61009481610082565b811461009e575f5ffd5b50565b5f815190506100af8161008b565b92915050565b5f73ffffffffffffffffffffffffffffffffffffffff82169050919050565b5f6100de826100b5565b9050919050565b6100ee816100d4565b81146100f8575f5ffd5b50565b5f81519050610109816100e5565b92915050565b5f5f604083850312156101255761012461007e565b5b5f610132858286016100a1565b9250506020610143858286016100fb565b9150509250929050565b6103348061015a5f395ff3fe608060405234801561000f575f5ffd5b506004361061003f575f3560e01c80630c55699c14610043578063812600df146100615780638da5cb5b1461007d575b5f5ffd5b61004b61009b565b6040516100589190610198565b60405180910390f35b61007b600480360381019061007691906101df565b6100a0565b005b61008561015b565b6040516100929190610249565b60405180910390f35b5f5481565b73__$be1f948b51d7751f24a6f064c9f8548c6c$__63208b31165f54836040518363ffffffff1660e01b81526004016100da929190610271565b602060405180830381865af41580156100f5573d5f5f3e3d5ffd5b505050506040513d601f19601f8201168201806040525081019061011991906102ac565b5f819055507f230c08f549f5f9e591e87490c6c26b3715ba3bdbe74477c4ec927b160763f767815f546040516101509291906102d7565b60405180910390a150565b60015f9054906101000a900473ffffffffffffffffffffffffffffffffffffffff1681565b5f819050919050565b61019281610180565b82525050565b5f6020820190506101ab5f830184610189565b92915050565b5f5ffd5b6101be81610180565b81146101c8575f5ffd5b50565b5f813590506101d9816101b5565b92915050565b5f602082840312156101f4576101f36101b1565b5b5f610201848285016101cb565b91505092915050565b5f73ffffffffffffffffffffffffffffffffffffffff82169050919050565b5f6102338261020a565b9050919050565b61024381610229565b82525050565b5f60208201905061025c5f83018461023a565b92915050565b61026b81610180565b82525050565b5f6040820190506102845f830185610262565b6102916020830184610262565b9392505050565b5f815190506102a6816101b5565b92915050565b5f602082840312156102c1576102c06101b1565b5b5f6102ce84828501610298565b91505092915050565b5f6040820190506102ea5f830185610189565b6102f76020830184610189565b939250505056fea26469706673582212201f96f33ea99b42e739a30460644bfd683e34e6fcb2a4d5c3fcebd5006cbbc99d64736f6c634300081c0033",
  "deployedBytecode": "0x608060405234801561000f575f5ffd5b506004361061003f575f3560e01c80630c55699c14610043578063812600df146100615780638da5cb5b1461007d575b5f5ffd5b61004b61009b565b6040516100589190610198565b60405180910390f35b61007b600480360381019061007691906101df565b6100a0565b005b61008561015b565b6040516100929190610249565b60405180910390f35b5f5481565b73__$be1f948b51d7751f24a6f064c9f8548c6c$__63208b31165f54836040518363ffffffff1660e01b81526004016100da929190610271565b602060405180830381865af41580156100f5573d5f5f3e3d5ffd5b505050506040513d601f19601f8201168201806040525081019061011991906102ac565b5f819055507f230c08f549f5f9e591e87490c6c26b3715ba3bdbe74477c4ec927b160763f767815f546040516101509291906102d7565b60405180910390a150565b60015f9054906101000a900473ffffffffffffffffffffffffffffffffffffffff1681565b5f819050919050565b61019281610180565b82525050565b5f6020820190506101ab5f830184610189565b92915050565b5f5ffd5b6101be81610180565b81146101c8575f5ffd5b50565b5f813590506101d9816101b5565b92915050565b5f602082840312156101f4576101f36101b1565b5b5f610201848285016101cb565b91505092915050565b5f73ffffffffffffffffffffffffffffffffffffffff82169050919050565b5f6102338261020a565b9050919050565b61024381610229565b82525050565b5f60208201905061025c5f83018461023a565b92915050565b61026b81610180565b82525050565b5f6040820190506102845f830185610262565b6102916020830184610262565b9392505050565b5f815190506102a6816101b5565b92915050565b5f602082840312156102c1576102c06101b1565b5b5f6102ce84828501610298565b91505092915050565b5f6040820190506102ea5f830185610189565b6102f76020830184610189565b939250505056fea26469706673582212201f96f33ea99b42e739a30460644bfd683e34e6fcb2a4d5c3fcebd5006cbbc99d64736f6c634300081c0033",
  "linkReferences": {
    "src/Counter.sol": {
      "Increment": [
        {
          "start": 508,
          "length": 20
        }
      ]
    }
  },
  "deployedLinkReferences": {
    "src/Counter.sol": {
      "Increment": [
        {
          "start": 162,
          "length": 20
        }
      ]
    }
  },
  "metadata": "{\"compiler\":{\"version\":\"0.8.28+commit.7893614a\"},\"language\":\"Solidity\",\"output\":{\"abi\":[{\"inputs\":[{\"internalType\":\"uint256\",\"name\":\"start\",\"type\":\"uint256\"},{\"internalType\":\"address\",\"name\":\"initialOwner\",\"type\":\"address\"}],\"stateMutability\":\"nonpayable\",\"type\":\"constructor\"},{\"anonymous\":false,\"inputs\":[{\"indexed\":false,\"internalType\":\"uint256\",\"name\":\"by\",\"type\":\"uint256\"},{\"indexed\":false,\"internalType\":\"uint256\",\"name\":\"newValue\",\"type\":\"uint256\"}],\"name\":\"Incremented\",\"type\":\"event\"},{\"inputs\":[{\"internalType\":\"uint256\",\"name\":\"by\",\"type\":\"uint256\"}],\"name\":\"inc\",\"outputs\":[],\"stateMutability\":\"nonpayable\",\"type\":\"function\"},{\"inputs\":[],\"name\":\"owner\",\"outputs\":[{\"internalType\":\"address\",\"name\":\"\",\"type\":\"address\"}],\"stateMutability\":\"view\",\"type\":\"function\"},{\"inputs\":[],\"name\":\"x\",\"outputs\":[{\"internalType\":\"uint256\",\"name\":\"\",\"type\":\"uint256\"}],\"stateMutability\":\"view\",\"type\":\"function\"}],\"devdoc\":{\"kind\":\"dev\",\"methods\":{},\"title\":\"A counter\",\"version\":1},\"userdoc\":{\"kind\":\"user\",\"methods\":{\"inc(uint256)\":{\"notice\":\"increase the counter\"}},\"version\":1}},\"settings\":{\"compilationTarget\":{\"src/Counter.sol\":\"Counter\"},\"evmVersion\":\"prague\",\"libraries\":{},\"metadata\":{\"bytecodeHash\":\"ipfs\"},\"optimizer\":{\"enabled\":false,\"runs\":200},\"remappings\":[\":fakestd/=lib/fakestd/src/\"]},\"sources\":{\"src/Counter.sol\":{\"keccak256\":\"0xb35c7b0517143f45d51ff7295b3a10c68246d4611e111a82a4da57454d864fe7\",\"license\":\"UNLICENSED\",\"urls\":[\"bzz-raw://32859efad9e2a7f18f86ff911f9a597269de1f4a4d27e00cd3df4cb6d0e53e05\",\"dweb:/ipfs/QmSwqGG19WWK2vhjZtGadrL3REQmFg5ahyBRfHiWNdsuy8\"]}},\"version\":1}",
  "devdoc": {
    "kind": "dev",
    "methods": {},
    "title": "A counter",
    "version": 1
  },
  "userdoc": {
    "kind": "user",
    "methods": {
      "inc(uint256)": {
        "notice": "increase the counter"
      }
    },
    "version": 1
  }
} as const;