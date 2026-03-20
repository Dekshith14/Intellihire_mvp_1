import traceback
from coding_evaluator import CodingEvaluator
import main

cpp_code = """
class Solution {
public:
    int solution(int x) {
        return x * 2;
    }
};
"""

java_code = """
class Solution {
    public int solution(int x) {
        return x * 2;
    }
}
"""

print("Testing C++")
try:
    wrapped = CodingEvaluator.wrap_code(cpp_code, "cpp")
    res = main._run_locally("cpp", wrapped, "5")
    print(res)
except Exception as e:
    traceback.print_exc()

print("Testing Java")
try:
    wrapped = CodingEvaluator.wrap_code(java_code, "java")
    res = main._run_locally("java", wrapped, "5")
    print(res)
except Exception as e:
    traceback.print_exc()
