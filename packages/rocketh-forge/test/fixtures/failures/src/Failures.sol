// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Les numéros de ligne se comptent en octets: é, ü, 日本 🎲 are more than one each.

interface IMissing {
    function ping() external returns (uint256);

    function poke() external;
}

library Sums {
    error TooBig(uint256 value);

    function checked(uint256 a, uint256 b) internal pure returns (uint256) {
        if (a + b > 100) {
            revert TooBig(a + b);
        }
        return a + b;
    }

    /// linked: it runs by delegatecall
    function linked(uint256[] storage values, uint256 value) external {
        require(value != 13, "Sums: unlucky");
        values.push(value);
    }
}

function half(uint256 value) pure returns (uint256) {
    require(value % 2 == 0, "half: odd");
    return value / 2;
}

abstract contract Owned {
    address internal immutable owner;

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "Owned: not the owner");
        _;
    }

    function _hook(uint256 value) internal virtual {
        require(value != 7, "Owned: seven");
    }
}

contract Vault is Owned {
    error NotEnough(address who, uint256 wanted, uint256 available);

    mapping(address => uint256) public balances;
    uint256[] public items;

    function take(uint256 amount) external {
        _check(amount);
        balances[msg.sender] -= amount;
    }

    function _check(uint256 amount) internal pure {
        require(amount < 100, "Vault: too much");
    }

    function spend(uint256 amount) external view {
        if (balances[msg.sender] < amount) {
            revert NotEnough(msg.sender, amount, balances[msg.sender]);
        }
    }

    function item(uint256 i) external view returns (uint256) {
        return items[i];
    }

    function silent(bool ok) external pure {
        require(ok);
    }

    function burn() external {
        while (true) {
            items.push(1);
        }
    }

    function sweep() external onlyOwner {
        items.push(2);
    }

    function _hook(uint256 value) internal override {
        super._hook(value);
    }

    function hooked(uint256 value) external {
        _hook(value);
    }

    function linked(uint256 value) external {
        Sums.linked(items, value);
    }
}

contract Refusing {
    uint256 public immutable value;

    constructor(uint256 _value) {
        require(_value > 10, "Refusing: small");
        value = _value;
    }

    function fail() external view {
        revert(value == 11 ? "Refusing: eleven" : "Refusing: other");
    }
}

/// A proxy: what it is called for is run by `delegatecall`, and its failure passed on.
contract Proxy {
    address internal immutable implementation;

    constructor(address _implementation) {
        implementation = _implementation;
    }

    fallback() external payable {
        address to = implementation;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), to, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch ok
            case 0 { revert(0, returndatasize()) }
            default { return(0, returndatasize()) }
        }
    }
}

contract Game {
    Vault public immutable vault;
    uint256 public plays;

    constructor(Vault _vault) {
        vault = _vault;
    }

    function nestedRequire(uint256 amount) external {
        plays++;
        vault.take(amount);
    }

    function customError(uint256 amount) external {
        plays++;
        vault.spend(amount);
    }

    function panic(uint256 i) external {
        plays++;
        vault.item(i);
    }

    function nonContract(address target) external {
        plays++;
        IMissing(target).ping();
    }

    function nonContractNoReturn(address target) external {
        plays++;
        IMissing(target).poke();
    }

    function silent() external {
        plays++;
        vault.silent(false);
    }

    function wrongSelector() external {
        plays++;
        IMissing(address(vault)).ping();
    }

    function outOfGas() external {
        plays++;
        vault.burn{gas: 60000}();
    }

    function notOwner() external {
        vault.sweep();
    }

    function hooked(uint256 value) external {
        vault.hooked(value);
    }

    function linkedLibrary(uint256 value) external {
        vault.linked(value);
    }

    function internalLibrary(uint256 a, uint256 b) external {
        plays = Sums.checked(a, b);
    }

    function freeFunction(uint256 value) external {
        plays = half(value);
    }

    function failingConstructor(uint256 value) external returns (address) {
        return address(new Refusing(value));
    }

    function createdThenFails() external {
        new Refusing(11).fail();
    }

    /// The first failure is caught, and is not the one to report.
    function caughtThenFails() external {
        try vault.take(500) {
            plays++;
        } catch {
            plays--;
        }
        require(plays == 77, "Game: seventy-seven");
    }

    function caughtThenSilent() external {
        try vault.silent(false) {
            plays++;
        } catch {}
        require(plays == 77);
    }

    /// A low-level call to nobody succeeds, and the silent require is another matter.
    function lowLevelThenSilent(address target) external {
        (bool ok, ) = target.call(abi.encodeCall(IMissing.poke, ()));
        require(!ok);
    }

    function sendsTooMuch(address payable target) external {
        target.transfer(1 ether);
    }

    function recursive(uint256 left) external {
        require(left != 0, "Game: the end");
        this.recursive(left - 1);
    }

    function internallyRecursive(uint256 left) external {
        _down(left);
    }

    function _down(uint256 left) internal {
        require(left != 0, "Game: the bottom");
        _down(left - 1);
        plays++;
    }

    function throughProxy(address proxy, uint256 amount) external {
        Vault(proxy).take(amount);
    }

    function plain() external {}
}
