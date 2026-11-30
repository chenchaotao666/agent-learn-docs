// 215. 数组中的第K个最大元素
/**
 * @param {number[]} nums
 * @param {number} k
 * @return {number}
 */
var findKthLargest = function(nums, k) {
    var sortNums = nums.sort((a,b) => {
        return b-a;
    });

    return sortNums[k - 1]
};


206. 反转链表
/**
 * Definition for singly-linked list.
 * function ListNode(val, next) {
 *     this.val = (val===undefined ? 0 : val)
 *     this.next = (next===undefined ? null : next)
 * }
 */
/**
 * @param {ListNode} head
 * @return {ListNode}
 */
var reverseList = function(head) {
    var node = head;
    var nodes = [head];
    while (node) {
        node = node.next;
        if (node) {
            nodes.push(node);
        }
    }

    for (var i=nodes.length - 1; i>0; i--) {
        var n = nodes[i];
        n.next = nodes[i-1]
    }

    if (nodes[0]) {
        nodes[0].next = null;
    }
    
    return nodes[nodes.length - 1]
};


55. 跳跃游戏
给你一个非负整数数组 nums ，你最初位于数组的 第一个下标 。数组中的每个元素代表你在该位置可以跳跃的最大长度。
判断你是否能够到达最后一个下标，如果可以，返回 true ；否则，返回 false 。

/**
 * @param {number[]} nums
 * @return {boolean}
 */
var canJump = function (nums) {
    if (nums.length === 1) {
        return true;
    }

    var maxReach = 0;

    for (var i = 0; i < nums.length - 1; i++) {
        var num = nums[i];

        maxReach = Math.max(maxReach, i + num);

        if (maxReach <= i) {
            return false;
        }

        if (maxReach >= nums.length - 1) {
            return true;
        }
    }

    return false;
};

canJump([3, 2, 1, 0, 4]);


53. 最大子数组和
给你一个整数数组 nums ，请你找出一个具有最大和的连续子数组（子数组最少包含一个元素），返回其最大和。

子数组是数组中的一个连续部分。
/**
 * @param {number[]} nums
 * @return {number}
 */
var maxSubArray = function(nums) {
    var dp = [];

    dp[0] = nums[0];

    var max = nums[0];

    for (var i=1; i<nums.length; i++) {
        dp[i] = Math.max(dp[i-1] + nums[i], nums[i]);

        max = Math.max(dp[i], max);
    }

    return max;
};

70. 爬楼梯
假设你正在爬楼梯。需要 n 阶你才能到达楼顶。

每次你可以爬 1 或 2 个台阶。你有多少种不同的方法可以爬到楼顶呢？
/**
 * @param {number} n
 * @return {number}
 */
var climbStairs = function(n) {
    var dp = [];

    dp[0] = 1;

    dp[1] = 2;

    for (var i = 2; i< n; i++) {
        dp[i] = dp[i - 1] + dp[i - 2];
    }

    return dp[n-1];
};


46. 全排列
给定一个不含重复数字的数组 nums ，返回其 所有可能的全排列 。你可以 按任意顺序 返回答案。
/**
 * @param {number[]} nums
 * @return {number[][]}
 */
var permute = function(nums) {
    var used = new Set();
    var path = [];
    var result = [];

    var backtravel = function() {
        if (path.length === nums.length) {
            result.push([...path])
            return;
        }

        for (var i=0; i < nums.length; i++) {
            var num = nums[i];
            if (used.has(num)) {
                continue;
            }

            path.push(nums[i]);
            used.add(nums[i]);

            backtravel();

            path.pop();
            used.delete(num);
        }
    }

    backtravel();

    return result
};


560. 和为 K 的子数组
给你一个整数数组 nums 和一个整数 k ，请你统计并返回 该数组中和为 k 的子数组的个数 。

子数组是数组中元素的连续非空序列。
/**
 * @param {number[]} nums
 * @param {number} k
 * @return {number}
 */
var subarraySum = function(nums, k) {
    let count = 0;

    for (let i = 0; i < nums.length; i++) {
        let sum = 0;

        for (let j = i; j < nums.length; j++) {
            sum += nums[j];

            if (sum === k) {
                count++;
            }
        }
    }

    return count;
};

102. 二叉树的层序遍历
给你二叉树的根节点 root ，返回其节点值的 层序遍历 。 （即逐层地，从左到右访问所有节点）。

/**
 * Definition for a binary tree node.
 * function TreeNode(val, left, right) {
 *     this.val = (val===undefined ? 0 : val)
 *     this.left = (left===undefined ? null : left)
 *     this.right = (right===undefined ? null : right)
 * }
 */
/**
 * @param {TreeNode} root
 * @return {number[][]}
 */
var levelOrder = function(root) {
    if (!root) return [];

    let result = [[root.val]];

    let nodes = [root];

    while (nodes.length > 0) {
        let level = [];
        let nextNodes = [];

        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var left = node.left;
            var right = node.right;

            if (left !== null) {
                nextNodes.push(left);
                level.push(left.val);
            }

            if (right !== null) {
                nextNodes.push(right);
                level.push(right.val);
            }
        }

        nodes = nextNodes;

        if (level.length) {
            result.push(level);
        }
    }

    return result;
};

200. 岛屿数量
给你一个由 '1'（陆地）和 '0'（水）组成的的二维网格，请你计算网格中岛屿的数量。

岛屿总是被水包围，并且每座岛屿只能由水平方向和/或竖直方向上相邻的陆地连接形成。

此外，你可以假设该网格的四条边均被水包围。

/**
 * @param {character[][]} grid
 * @return {number}
 */
var numIslands = function(grid) {
    let n = grid.length;
    let m = grid[0].length;
    let count = 0;

    for (var i = 0; i < n; i++) {
        for (var j = 0; j < m; j++) {
            if (grid[i][j] === '1') {
                count++;
                dfs(i, j, n, m, grid);
            }
        }
    }

    return count;
};

var dfs = function(i, j, n, m, grid) {
    if (i < 0 || i >= n || j < 0 || j >= m) {
        return;
    }

    if (grid[i][j] === '0') {
        return;
    }

    grid[i][j] = '0';

    dfs(i-1, j, n, m, grid);
    dfs(i+1, j, n, m, grid);
    dfs(i, j-1, n, m, grid);
    dfs(i, j+1, n, m, grid);
}


56. 合并区间
以数组 intervals 表示若干个区间的集合，其中单个区间为 intervals[i] = [starti, endi] 。请你合并所有重叠的区间，并返回 一个不重叠的区间数组，该数组需恰好覆盖输入中的所有区间 。

/**
 * @param {number[][]} intervals
 * @return {number[][]}
 */
var merge = function(intervals) {
    let idx = 0;
    while (idx < intervals.length - 1) {
        var crossIndexs = [];
        for (var i = idx + 1; i < intervals.length; i++) {
            if (isCross(intervals[idx], intervals[i])) {
                intervals[idx] = mix(intervals[idx], intervals[i]);
                crossIndexs.push(i);
            }
        }
        
        if (crossIndexs.length > 0) {
            crossIndexs.reverse().forEach((val) => {
                intervals.splice(val, 1);
            })
        } else {
            idx++;
        }
    }

    return intervals;
};

var isCross = function(arr1, arr2) {
    let start1 = arr1[0]
    let end1 = arr1[1]
    let start2 = arr2[0]
    let end2 = arr2[1]

    if (end1 >= start2 && start1 <= start2) {
        return true;
    } else if (end2 >= start1 && start2 <= start1) {
        return true;
    }

    return false;
}

var mix = function(arr1, arr2) {
    let start1 = arr1[0]
    let end1 = arr1[1]
    let start2 = arr2[0]
    let end2 = arr2[1]

    if (end1 >= start2 && start1 <= start2) {
        return [Math.min(arr1[0], arr2[0]), Math.max(arr1[1], arr2[1])];
    } else if (end2 >= start1 && start2 <= start1) {
        return [Math.min(arr1[0], arr2[0]), Math.max(arr1[1], arr2[1])];
    }
}


20. 有效的括号
给定一个只包括 '('，')'，'{'，'}'，'['，']' 的字符串 s ，判断字符串是否有效。

/**
 * @param {string} s
 * @return {boolean}
 */
var isValid = function(s) {
    let zhan = [];
    let arr = s.split("");

    arr.forEach((val) => {
        if (zhan[zhan.length - 1] === '(' && val === ')' || 
        zhan[zhan.length - 1] === '{' && val === '}' || 
        zhan[zhan.length - 1] === '[' && val === ']' ) {
            zhan.pop()
        } else {
            zhan.push(val)
        }
    })

    return zhan.length === 0
};


704. 二分查找
给定一个 n 个元素有序的（升序）整型数组 nums 和一个目标值 target  ，写一个函数搜索 nums 中的 target，如果 target 存在返回下标，否则返回 -1。

你必须编写一个具有 O(log n) 时间复杂度的算法。
/**
 * @param {number[]} nums
 * @param {number} target
 * @return {number}
 */
var search = function(nums, target) {
    let left = 0;
    let right = nums.length;

    while (left <= right) {
        let mid = Math.floor((left + right) / 2);

        if (nums[mid] === target) {
            return mid;
        } else if (nums[mid] < target) {
            left = mid + 1;
        } else {
            right = mid - 1;
        }
    }

    return -1;
};


1. 两数之和
给定一个整数数组 nums 和一个整数目标值 target，请你在该数组中找出 和为目标值 target  的那 两个 整数，并返回它们的数组下标。

你可以假设每种输入只会对应一个答案，并且你不能使用两次相同的元素。
/**
 * @param {number[]} nums
 * @param {number} target
 * @return {number[]}
 */
var twoSum = function(nums, target) {
    var sum = 0;

    for (var i = 0; i<nums.length; i++) {
        for (var j=i+1;j<nums.length; j++) {
            if (nums[i] + nums[j] === target) {
                return [i, j];
            }
        }
    }

    return []
};

3. 无重复字符的最长子串
给定一个字符串 s ，请你找出其中不含有重复字符的 最长 子串 的长度。
/**
 * @param {string} s
 * @return {number}
 */
var lengthOfLongestSubstring = function (s) {
    var max = 0;

    var arr = s.split("");

    for (var i = 0; i < arr.length; i++) {
        var subArr = [];
        subArr.push(arr[i]);

        for (var j = i + 1; j < arr.length; j++) {
            if (subArr.indexOf(arr[j]) === -1) {
                subArr.push(arr[j]);
            } else {
                break;
            }

        }
        max = Math.max(subArr.length, max)
    }

    return max
};


283. 移动零
给定一个数组 nums，编写一个函数将所有 0 移动到数组的末尾，同时保持非零元素的相对顺序。

请注意 ，必须在不复制数组的情况下原地对数组进行操作。
/**
 * @param {number[]} nums
 * @return {void} Do not return anything, modify nums in-place instead.
 */
var moveZeroes = function(nums) {
    var idx = 0;

    var len = nums.length;

    while(idx < len) {
        if (nums[idx] === 0) {
            nums.splice(idx, 1);
            nums.push(0);

            len--;
        } else {
            idx++;
        }
    }
};