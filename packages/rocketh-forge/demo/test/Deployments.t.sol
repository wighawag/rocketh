// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// No forge-std needed: the generated code declares the cheatcodes it uses, and a failed `require`
// fails the test.
import {Deployer, getDeployer} from "../generated/solidity/Deployments.g.sol";
import {RockethDeployment} from "../generated/solidity/Deployments.g.sol";
import {IDiamond, IPinned} from "../generated/solidity/DeploymentInterfaces.g.sol";
import {Counter} from "../src/Counter.sol";
import {Greeter} from "../src/Greeter.sol";
import {Tripler} from "../src/Tripler.sol";

interface EnvVm {
    function envOr(string calldata name, string calldata defaultValue) external view returns (string memory);
}

interface PrankVm {
    function prank(address msgSender) external;
    function expectRevert(bytes calldata revertData) external;
}

contract DeploymentsTest {
    Deployer deployer;

    function setUp() public {
        deployer = getDeployer();
    }

    // the fixture under a plain `forge test`; the end-to-end test also runs this suite on a fork of
    //  a network with saved records, telling it which environment to expect
    function test_readsTheExpectedDeployments() public view {
        EnvVm vm = EnvVm(address(uint160(uint256(keccak256("hevm cheat code")))));
        string memory expected = vm.envOr("EXPECTED_ROCKETH_ENVIRONMENT", string("fixture"));
        require(keccak256(bytes(deployer.environment())) == keccak256(bytes(expected)), "not the expected deployments");
    }

    function test_plainContract() public {
        Counter counter = deployer.Counter();
        require(address(counter) == deployer.getAddress("Counter"), "address");
        require(address(counter).code.length > 0, "no code");
        require(counter.x() == 42, "constructor argument");
        counter.inc();
        require(counter.x() == 43, "inc");
        // the fixture's head block is restored, so the deployment is not in the future
        require(counter.deployedAt() <= block.timestamp && counter.deployedAt() > 1, "timestamp");
    }

    function test_deterministicDeployment() public view {
        Counter counter = deployer.DeterministicCounter();
        // deployed with 7, then incremented by the multisig, whose step was impersonated
        require(counter.x() == 8, "constructor argument and the multisig's step");
        require(counter.lastCaller() == 0x1111111111111111111111111111111111111111, "the multisig's step");
        RockethDeployment memory deployment = deployer.get("DeterministicCounter");
        require(deployment.addr == address(counter), "get");
        address factory = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
        address expected = address(
            uint160(
                uint256(
                    keccak256(
                        abi.encodePacked(
                            bytes1(0xff),
                            factory,
                            bytes32(0),
                            keccak256(abi.encodePacked(deployment.bytecode, deployment.args))
                        )
                    )
                )
            )
        );
        require(address(counter) == expected, "create2 address");
    }

    function test_proxyIsTypedWithItsImplementation() public {
        Greeter greeter = deployer.Greeter();
        require(keccak256(bytes(greeter.greeting())) == keccak256("hello"), "initialised through the proxy");
        greeter.setGreeting("hi");
        require(keccak256(bytes(greeter.greeting())) == keccak256("hi"), "setGreeting");
        require(address(greeter) == address(deployer.Greeter_Proxy()), "the proxy's address");
        require(address(greeter) != address(deployer.Greeter_Implementation()), "not the implementation");
    }

    function test_diamondIsTypedWithItsMergedAbi() public {
        IDiamond diamond = deployer.Diamond();
        require(diamond.increment(3) == 3, "increment");
        require(diamond.count() == 3, "count");
        // from a facet the diamond adds itself
        require(diamond.supportsInterface(0x01ffc9a7), "supportsInterface");
        // from the second facet, whose event `count` is left out of IDiamond, not renamed
        require(diamond.ping() == 1, "ping");
    }

    function test_libraryIsAnAddress() public view {
        // a library cannot be a Solidity type: its accessor returns its address
        address mathLib = deployer.MathLib();
        require(mathLib == deployer.getAddress("MathLib"), "address");
        require(mathLib.code.length > 0, "no code");
        // the contract linked to it calls it
        Tripler tripler = deployer.Tripler();
        require(tripler.triple(5) == 15, "linked");
    }

    function test_contractOfAnotherCompilerVersionIsAnInterface() public view {
        // compiled by another solc than the rest, it cannot be imported next to them: its accessor
        //  returns an interface generated from its ABI
        IPinned pinned = deployer.Pinned();
        require(pinned.answer() == 42, "answer");
    }

    // an accessor reads with cheatcodes only, never a call: `vm.prank` and `vm.expectRevert` apply to
    //  the call made on what it returns, as they would on a contract variable
    function test_prankAppliesToTheCallOnTheAccessor() public {
        PrankVm vm = PrankVm(address(uint160(uint256(keccak256("hevm cheat code")))));
        address alice = address(0xA11CE);
        vm.prank(alice);
        deployer.Counter().inc();
        require(deployer.Counter().lastCaller() == alice, "sent by alice");
    }

    function test_expectRevertAppliesToTheCallOnTheAccessor() public {
        PrankVm vm = PrankVm(address(uint160(uint256(keccak256("hevm cheat code")))));
        vm.expectRevert(bytes("ALREADY_INITIALISED"));
        deployer.Greeter().init("again");
    }

    function test_unknownName() public view {
        require(!deployer.has("Nothing"), "has");
        require(deployer.getAddress("Nothing") == address(0), "getAddress");
        require(deployer.has("Counter"), "has Counter");
    }
}
