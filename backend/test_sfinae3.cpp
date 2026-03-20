#include <iostream>
#include <vector>
#include <string>
#include <type_traits>

using namespace std;

class Solution {
public:
    int solution(vector<int>& arr) {
        return arr.size();
    }
};

int main() {
    Solution sol;
    
    // Check if we can invoke solution with an lvalue vector<int>
    cout << "is_invocable (lvalue): " << is_invocable_v<decltype(&Solution::solution), Solution&, vector<int>&> << endl;
    cout << "is_invocable (rvalue): " << is_invocable_v<decltype(&Solution::solution), Solution&, vector<int>> << endl;
    
    return 0;
}
